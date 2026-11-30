import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient, getSupabaseAdmin } from "@/lib/server/supabaseAdmin";
import {
  buildMediaProxyUrl,
  getStorageBucket,
  isInlineDataUrl,
  normalizeStoragePath,
  redactInlineDataUrls,
} from "@/lib/server/storage";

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
  const { data: asset, error } = await db
    .from("source_assets")
    .select("*, processing_jobs(*), identification_candidates(*)")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (error || !asset) {
    return NextResponse.json({ detail: "Asset not found" }, { status: 404 });
  }

  const signedUrl = buildMediaProxyUrl(asset.id, "original");

  // Fetch linked library items via item_sources
  const { data: itemSources } = await db
    .from("item_sources")
    .select("*, library_items(*)")
    .eq("source_asset_id", id);

  const libraryItems = (itemSources || [])
    .map((is: { library_items?: unknown }) => is.library_items)
    .filter(Boolean);

  const jobs = asset.processing_jobs || [];
  jobs.sort(
    (a: { created_at?: string }, b: { created_at?: string }) =>
      new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
  const latestJob = jobs[0] || null;

  return NextResponse.json(
    redactInlineDataUrls({
      ...asset,
      signed_url: signedUrl,
      latest_status: latestJob?.status || null,
      latest_job: latestJob,
      library_items: libraryItems || [],
    })
  );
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
  const { data: asset, error: lookupError } = await db
    .from("source_assets")
    .select("file_path")
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (lookupError) {
    return NextResponse.json({ detail: "Could not look up the source asset" }, { status: 500 });
  }
  if (!asset) {
    return NextResponse.json({ detail: "Asset not found" }, { status: 404 });
  }

  const inline = isInlineDataUrl(asset.file_path);
  if (!inline) {
    const bucket = getStorageBucket();
    const key = typeof asset.file_path === "string" ? normalizeStoragePath(asset.file_path, bucket) : "";
    const parts = key.split("/");
    if (key === asset.file_path && parts.length === 3 && parts[0] === "screenshots") parts.shift();
    const [owner, file] = parts;
    if (
      parts.length !== 2 ||
      owner !== user.id ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]+$/.test(file)
    ) {
      return NextResponse.json({ detail: "Cannot verify the screenshot storage path" }, { status: 409 });
    }
    try {
      const storage = getSupabaseAdmin(true).storage;
      const { data, error } = await storage.from(bucket).remove([key]);
      if (error || !Array.isArray(data)) throw new Error("Storage deletion was not confirmed");
      if (data.length === 0) {
        const { data: foundBucket, error: bucketError } = await storage.getBucket(bucket);
        if (bucketError || !foundBucket) throw new Error("Screenshot bucket is unavailable");
      }
    } catch {
      return NextResponse.json(
        { detail: "Could not remove screenshot storage; retry deletion" },
        { status: 502 }
      );
    }
  }

  const deletion = db.from("source_assets").delete().eq("id", id).eq("user_id", user.id);
  if (inline) deletion.like("file_path", "data:%");
  else deletion.eq("file_path", asset.file_path);
  const { data: deleted, error: deleteError } = await deletion.select("id").maybeSingle();
  if (deleteError) {
    return NextResponse.json({ detail: "Could not delete the source record; retry deletion" }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ detail: "The source asset changed; retry deletion" }, { status: 409 });
  }

  return NextResponse.json({ success: true, message: "Asset deleted" });
}
