import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { buildMediaProxyUrl, redactInlineDataUrls } from "@/lib/server/storage";
import { normalizeContentType, providerUrlFromMetadata, resolveDirectUrl, sanitizeExternalUrl } from "@/lib/server/linkResolver";
import { isContentTypeConstraintError, withColumnFallback } from "@/lib/server/schemaFallback";
import { isTextCapture, skipsGeneratedLink, textCaptureMaxBody, textCaptureMaxTitle } from "@/lib/textCapture";
import { canPreviewSource } from "@/lib/sourceMedia";
import { LibraryOrganizationError, parseLibraryOrganizationFilters, parseLibraryOrganizationPatch } from "@/lib/server/libraryOrganization";
import crypto from "crypto";

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const contentType = searchParams.get("content_type");
  const subcategory = searchParams.get("subcategory");
  const consumptionStatus = searchParams.get("consumption_status");
  // Completed items live on their own tab, so the library can ask to hide them.
  const CONSUMPTION_STATES = new Set(["want_to_consume", "consuming", "completed", "on_hold", "dropped"]);
  const excludedStatuses = (searchParams.get("exclude_status") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => CONSUMPTION_STATES.has(value));
  const verificationStatus = searchParams.get("verification_status");
  const search = searchParams.get("search")?.trim();
  const rawLimit = searchParams.get("limit") ?? "20";
  const rawOffset = searchParams.get("offset") ?? "0";
  const limit = Number(rawLimit);
  const offset = Number(rawOffset);
  if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
    return NextResponse.json({ detail: "limit must be an integer between 1 and 100" }, { status: 422 });
  }
  if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset + (limit - 1))) {
    return NextResponse.json({ detail: "offset must be a nonnegative integer within the safe range" }, { status: 422 });
  }

  let organization: ReturnType<typeof parseLibraryOrganizationFilters>;
  try {
    organization = parseLibraryOrganizationFilters(searchParams);
  } catch (err: unknown) {
    if (!(err instanceof LibraryOrganizationError)) throw err;
    return NextResponse.json({ detail: err.message }, { status: 422 });
  }

  // Sort column/direction come from the client, so whitelist both. An unknown
  // column would otherwise make PostgREST reject the whole request.
  const SORTABLE_COLUMNS = new Set([
    "created_at",
    "updated_at",
    "title",
    "user_rating",
    "release_year",
  ]);
  const requestedSort = searchParams.get("sort_by") || "created_at";
  const sortBy = SORTABLE_COLUMNS.has(requestedSort) ? requestedSort : "created_at";
  const requestedOrder = (
    searchParams.get("sort_order") ||
    searchParams.get("order") ||
    "desc"
  ).toLowerCase();
  const ascending = requestedOrder === "asc";

  const db = createAuthenticatedClient(user.token);
  const selectMatches = (head = false) => {
    let matches = db
      .from("library_items")
      .select("*, item_sources(*, source_assets(*, processing_jobs(status, created_at)))", { count: "exact", head })
      .eq("user_id", user.id)
      .eq("archived", organization.archived);
    if (organization.favorite !== undefined) matches = matches.eq("favorite", organization.favorite);
    if (organization.tag !== undefined) matches = matches.contains("tags", JSON.stringify([organization.tag]));
    if (organization.collection !== undefined) matches = matches.contains("collections", JSON.stringify([organization.collection]));
    if (contentType) matches = matches.eq("content_type", contentType);
    if (subcategory) matches = matches.eq("subcategory", subcategory);
    if (consumptionStatus) matches = matches.eq("consumption_status", consumptionStatus);
    if (excludedStatuses.length > 0) {
      matches = matches.not("consumption_status", "in", `(${excludedStatuses.join(",")})`);
    }
    if (verificationStatus) matches = matches.eq("verification_status", verificationStatus);
    if (search) {
      const literal = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const operand = '"' + literal.replace(/["\\]/g, "\\$&") + '"';
      matches = matches.or(
        ["title", "creator", "subcategory", "genre", "overview"]
          .map((field) => field + ".imatch." + operand)
          .join(",")
      );
    }
    return matches;
  };

  let query = selectMatches()
    .eq("item_sources.source_assets.processing_jobs.user_id", user.id)
    .order("created_at", { referencedTable: "item_sources.source_assets.processing_jobs", ascending: false })
    .order("id", { referencedTable: "item_sources.source_assets.processing_jobs", ascending: false })
    .limit(1, { referencedTable: "item_sources.source_assets.processing_jobs" })
    .order(sortBy, { ascending, nullsFirst: false });
  if (sortBy !== "created_at") query = query.order("created_at", { ascending: false });
  query = query.order("id", { ascending: false });

  const { data: items, error, count } = await query.range(offset, offset + (limit - 1));

  if (offset > 0 && error?.code === "PGRST103") {
    const result = await selectMatches(true);
    if (result.error) {
      console.error("[Library] List failed", result.error.code ?? "unknown");
      return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
    }
    return NextResponse.json({ total: result.count ?? 0, items: [] });
  }

  if (error) {
    console.error("[API] Unexpected provider error", error?.code ?? "unknown");
    return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
  }

  const enriched = await Promise.all(
    (items || []).map(async (item) => {
      const firstSource = item.item_sources?.[0]?.source_assets;
      type JobSummary = { status: string; created_at: string };
      let latestJob: JobSummary | undefined;
      const sources = item.item_sources?.map((link: Record<string, unknown> & {
        source_assets: (Record<string, unknown> & { processing_jobs?: JobSummary[] }) | null;
      }) => {
        if (!link.source_assets) return link;
        const { processing_jobs, ...asset } = link.source_assets;
        const job = processing_jobs?.[0];
        if (job && (!latestJob || Date.parse(job.created_at) > Date.parse(latestJob.created_at))) {
          latestJob = job;
        }
        return { ...link, source_assets: asset };
      });
      // Serve screenshots through the authenticated media proxy instead of
      // embedding multi-megabyte base64 payloads in the list response.
      const screenshotUrl = firstSource?.id && canPreviewSource(firstSource.mime_type)
        ? buildMediaProxyUrl(firstSource.id, "original")
        : null;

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
          providerUrl:
            mediamind?.direct_url || providerUrlFromMetadata(providerMetadata),
          providerName: item.external_provider,
          externalId: item.external_id,
        }));

      return {
        ...item,
        item_sources: sources,
        processing_status: latestJob?.status ?? null,
        content_type: contentType,
        subcategory: item.subcategory ?? mediamind?.subcategory ?? null,
        direct_url: directUrl,
        screenshot_url: screenshotUrl,
      };
    })
  );

  return NextResponse.json({
    total: count ?? enriched.length,
    items: redactInlineDataUrls(enriched),
  });
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);

  try {
    const body = await req.json();
    const organization = parseLibraryOrganizationPatch(body);

    // Whitelist user-editable fields. Never spread an untrusted body into an
    // insert: it could target ownership or provider columns.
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
      "genre",
      "isbn",
      "language",
      "publisher",
      "runtime_minutes",
      "total_seasons",
      "total_episodes",
    ] as const;

    const values: Record<string, unknown> = {};
    for (const field of allowedFields) {
      if (field in body) values[field] = body[field];
    }

    const title =
      typeof values.title === "string" ? values.title.trim().slice(0, 500) : "";
    if (!title) {
      return NextResponse.json({ detail: "Title is required" }, { status: 400 });
    }
    values.title = title;

    if (typeof values.content_type === "string") {
      values.content_type = normalizeContentType(values.content_type);
    } else {
      values.content_type = "other";
    }
    const textNote = isTextCapture(values.content_type, values.subcategory);
    if (textNote && (
      title.length > textCaptureMaxTitle || typeof values.overview !== "string" ||
      !values.overview.trim() || values.overview.length > textCaptureMaxBody
    )) {
      return NextResponse.json({ detail: "Text notes need a title (1–160 characters) and text (1–12,000 characters)" }, { status: 422 });
    }
    if (typeof values.direct_url === "string") {
      values.direct_url = sanitizeExternalUrl(values.direct_url) || null;
    }

    let insertPayload: Record<string, unknown> = {
      ...values,
      id: crypto.randomUUID(),
      user_id: user.id,
      verification_status: "manual_entry",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const write = () =>
      withColumnFallback(
        insertPayload,
        (candidatePayload) =>
          db.from("library_items").insert({ ...candidatePayload, ...organization }).select("*").single(),
        "library_items insert (manual entry)"
      );

    let result = await write();
    if (result.error && isContentTypeConstraintError(result.error)) {
      console.warn(
        "[Library] content_type is not allowed by this database; storing as 'other'. " +
          "Apply migrations/007_add_article_and_newsletter_types.sql."
      );
      insertPayload = { ...insertPayload, content_type: "other" };
      result = await write();
    }

    if (result.error) {
      console.error("[Library] Create failed", result.error.code ?? "unknown");
      return NextResponse.json({ detail: "Could not save this item. Please try again." }, { status: 500 });
    }

    const created = result.data as Record<string, unknown> & {
      title?: string;
      creator?: string | null;
      content_type?: string | null;
      subcategory?: string | null;
      direct_url?: string | null;
      release_year?: number | null;
    };
    const contentType = normalizeContentType(created.content_type);
    const directUrl =
      created.direct_url ||
      (skipsGeneratedLink(contentType, created.subcategory) ? null : resolveDirectUrl({
        title: created.title || title,
        creator: created.creator,
        contentType,
        releaseYear: created.release_year,
      }));

    return NextResponse.json(
      {
        ...created,
        content_type: contentType,
        subcategory: created.subcategory ?? null,
        direct_url: directUrl,
        screenshot_url: null,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    if (err instanceof LibraryOrganizationError) {
      return NextResponse.json({ detail: err.message }, { status: 422 });
    }
    console.error("[Library] Create failed", err instanceof Error ? err.name : "unknown");
    return NextResponse.json(
      { detail: "Could not save this item. Check the details and try again." },
      { status: 400 }
    );
  }
}
