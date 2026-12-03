import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { isUploadedScreenshotCover, resolveCover } from "@/lib/server/coverResolver";

const BATCH = 6;

/**
 * Fills in missing artwork for the signed-in user's items.
 *
 * Cards should show the book cover or film poster rather than the screenshot a
 * person happened to upload. Items whose cover is still the uploaded screenshot
 * (or empty) are looked up a few at a time so a request stays short.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { data: items, error } = await db
    .from("library_items")
    .select("id, title, creator, content_type, direct_url, release_year, cover_image_url")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(120);

  if (error) {
    console.error("[Covers] Could not read library items", error.code ?? "unknown");
    return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
  }

  const pending = (items ?? []).filter((item) => isUploadedScreenshotCover(item.cover_image_url as string | null));
  const slice = pending.slice(0, BATCH);

  let updated = 0;
  await Promise.all(
    slice.map(async (item) => {
      const cover = await resolveCover({
        title: String(item.title ?? ""),
        creator: (item.creator as string | null) ?? null,
        contentType: String(item.content_type ?? "other"),
        directUrl: (item.direct_url as string | null) ?? null,
        releaseYear: (item.release_year as number | null) ?? null,
      });
      if (!cover) return;
      const { error: writeError } = await db
        .from("library_items")
        .update({ cover_image_url: cover })
        .eq("id", item.id)
        .eq("user_id", user.id);
      if (!writeError) updated += 1;
    })
  );

  return NextResponse.json({
    updated,
    remaining: Math.max(0, pending.length - slice.length),
    checked: slice.length,
  });
}
