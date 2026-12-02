import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { buildMediaProxyUrl, redactInlineDataUrls } from "@/lib/server/storage";
import { normalizeContentType, providerUrlFromMetadata, resolveDirectUrl, sanitizeExternalUrl } from "@/lib/server/linkResolver";
import { isContentTypeConstraintError, withColumnFallback } from "@/lib/server/schemaFallback";
import type { ItemProcessingRun, LinkedSourceAsset } from "@/types";
import { skipsGeneratedLink } from "@/lib/textCapture";
import { canPreviewSource } from "@/lib/sourceMedia";
import { LibraryOrganizationError, parseLibraryOrganizationPatch } from "@/lib/server/libraryOrganization";

type SourceRelation = {
  source_assets: (Omit<LinkedSourceAsset, "signed_url" | "crop_coordinates"> & { user_id: string }) | null;
  crop_coordinates: LinkedSourceAsset["crop_coordinates"];
};

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { id } = await params;
  const { data: item, error } = await db
    .from("library_items")
    .select("*, item_sources(crop_coordinates, source_assets(id,user_id,file_name,file_path,file_size_bytes,mime_type,sha256_hash,image_width,image_height,created_at))")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ detail: "Could not load the library item" }, { status: 500 });
  }
  if (!item) {
    return NextResponse.json({ detail: "Library item not found" }, { status: 404 });
  }

  const { item_sources: relations, ...record } = item;
  const ownedSources: LinkedSourceAsset[] = ((relations || []) as SourceRelation[]).flatMap((relation) => {
    const asset = relation.source_assets;
    if (asset?.user_id !== user.id) return [];
    return [{
      id: asset.id,
      file_name: asset.file_name,
      file_path: asset.file_path,
      file_size_bytes: asset.file_size_bytes,
      mime_type: asset.mime_type,
      sha256_hash: asset.sha256_hash,
      image_width: asset.image_width,
      image_height: asset.image_height,
      signed_url: canPreviewSource(asset.mime_type) ? buildMediaProxyUrl(asset.id, "original") : null,
      crop_coordinates: relation.crop_coordinates,
      created_at: asset.created_at,
    }];
  });
  let processingHistory: ItemProcessingRun[] = [];
  if (ownedSources.length > 0) {
    const history = await db.from("processing_runs")
      .select("id, source_asset_id, status, ai_model_name, prompt_version, created_at")
      .eq("user_id", user.id)
      .in("source_asset_id", ownedSources.map((source) => source.id))
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(30);
    if (history.error) {
      return NextResponse.json({ detail: "Could not load the item’s processing history" }, { status: 500 });
    }
    processingHistory = history.data ?? [];
  }

  const contentType = normalizeContentType(item.content_type);
  const providerMetadata = (item.provider_metadata || {}) as Record<string, unknown>;
  const mediamind = providerMetadata._mediamind as
    | { subcategory?: string | null; direct_url?: string | null }
    | undefined;
  const directUrl =
    item.direct_url ||
    (skipsGeneratedLink(contentType, item.subcategory ?? mediamind?.subcategory) ? null : resolveDirectUrl({
      title: item.title,
      creator: item.creator,
      contentType,
      releaseYear: item.release_year,
      providerUrl: mediamind?.direct_url || providerUrlFromMetadata(providerMetadata),
      providerName: item.external_provider,
      externalId: item.external_id,
    }));

  return NextResponse.json(
    redactInlineDataUrls({
      ...record,
      content_type: contentType,
      subcategory: item.subcategory ?? mediamind?.subcategory ?? null,
      direct_url: directUrl,
      sources: ownedSources,
      processing_history: processingHistory,
    })
  );
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { id } = await params;
  try {
    const body = await req.json();

    // Only allowlisted fields are user-editable. Ownership, ids, timestamps and
    // provider identifiers must never be reassigned through this endpoint.
    const allowedFields = [
      "title",
      "original_title",
      "creator",
      "content_type",
      "subcategory",
      "direct_url",
      "release_year",
      "overview",
      "cover_image_url",
      "consumption_status",
      "verification_status",
      "genre",
      "isbn",
      "language",
      "publisher",
      "runtime_minutes",
      "total_seasons",
      "total_episodes",
      "user_rating",
    ] as const;

    const updates: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (field in body) updates[field] = body[field];
    }
    const organization = parseLibraryOrganizationPatch(body);
    if (Object.keys(updates).length === 0 && Object.keys(organization).length === 0) {
      return NextResponse.json(
        { detail: "No editable fields were provided" },
        { status: 400 }
      );
    }
    if (typeof updates.direct_url === "string") {
      updates.direct_url = sanitizeExternalUrl(updates.direct_url) || null;
    }
    if (typeof updates.content_type === "string") {
      updates.content_type = normalizeContentType(updates.content_type);
    }
    if (typeof updates.verification_status === "string") {
      const allowedStatuses = ["verified", "manual_entry", "auto_accepted", "needs_review"];
      if (!allowedStatuses.includes(updates.verification_status)) {
        return NextResponse.json(
          { detail: "verification_status is not a valid state" },
          { status: 400 }
        );
      }
    }

    let patchPayload: Record<string, unknown> = {
      ...updates,
      updated_at: new Date().toISOString(),
    };

    const write = () =>
      withColumnFallback(
        patchPayload,
        (candidatePayload) =>
          db
            .from("library_items")
            .update({ ...candidatePayload, ...organization })
            .eq("id", id)
            .eq("user_id", user.id)
            .select("*, item_sources(*, source_assets(id,mime_type))")
            .maybeSingle(),
        `library_items update (item ${id})`
      );

    let result = await write();
    if (result.error && isContentTypeConstraintError(result.error)) {
      console.warn(
        "[Library] content_type is not allowed by this database; storing as 'other'. " +
          "Apply migrations/007_add_article_and_newsletter_types.sql."
      );
      patchPayload = { ...patchPayload, content_type: "other" };
      result = await write();
    }

    if (result.error) {
      return NextResponse.json({ detail: "Could not update the library item" }, { status: 500 });
    }
    if (!result.data) return NextResponse.json({ detail: "Library item not found" }, { status: 404 });

    if ((updates.verification_status as string | undefined) === "verified") {
      const { error: candidateError } = await db
        .from("identification_candidates")
        .update({
          review_status: "accepted",
          resolution_status: "resolved",
          resolved_at: new Date().toISOString(),
        })
        .eq("resolved_library_item_id", id)
        .eq("user_id", user.id)
        .not("review_status", "in", "(accepted,rejected)");
      if (candidateError) {
        console.warn("[Library] Could not clear review candidates for a verified item");
      }
    }

    const updated = result.data as Record<string, unknown> & {
      title?: string;
      creator?: string | null;
      content_type?: string | null;
      subcategory?: string | null;
      direct_url?: string | null;
      release_year?: number | null;
      external_provider?: string | null;
      external_id?: string | null;
      provider_metadata?: Record<string, unknown> | null;
      item_sources?: Array<{ source_assets?: { id?: string; mime_type?: string } | null }>;
    };
    const firstSource = updated.item_sources?.[0]?.source_assets;
    const screenshotUrl = firstSource?.id && canPreviewSource(firstSource.mime_type)
      ? buildMediaProxyUrl(firstSource.id, "original")
      : null;
    const contentType = normalizeContentType(updated.content_type);
    const providerMetadata = (updated.provider_metadata || {}) as Record<string, unknown>;
    const mediamind = providerMetadata._mediamind as
      | { subcategory?: string | null; direct_url?: string | null }
      | undefined;
    const directUrl =
      updated.direct_url ||
      (skipsGeneratedLink(contentType, updated.subcategory ?? mediamind?.subcategory) ? null : resolveDirectUrl({
        title: updated.title || "media",
        creator: updated.creator,
        contentType,
        releaseYear: updated.release_year,
        providerUrl: mediamind?.direct_url || providerUrlFromMetadata(providerMetadata),
        providerName: updated.external_provider,
        externalId: updated.external_id,
      }));

    return NextResponse.json({
      ...updated,
      content_type: contentType,
      subcategory: updated.subcategory ?? mediamind?.subcategory ?? null,
      direct_url: directUrl,
      screenshot_url: screenshotUrl,
    });
  } catch (err: unknown) {
    if (err instanceof LibraryOrganizationError) {
      return NextResponse.json({ detail: err.message }, { status: 422 });
    }
    console.error("[Library] Update failed", err instanceof Error ? err.name : "unknown");
    return NextResponse.json(
      { detail: "Could not update this item. Please try again." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { id } = await params;
  const { error } = await db
    .from("library_items")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    console.error("[API] Unexpected provider error", error?.code ?? "unknown");
    return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
  }

  return NextResponse.json({ success: true, message: "Item deleted" });
}
