import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";

const MAX_REVIEW = 4000;

interface ReviewPayload {
  rating: number | null;
  review: string;
}

/**
 * A completed item's review.
 *
 * There is no separate reviews table in the deployed schema, so the written
 * review lives in `item_notes` (one note per item, owned through RLS) and the
 * rating in `library_items.user_rating` as a 0–10 score. Both tables already
 * enforce `auth.uid()` ownership, so this route never trusts a caller id.
 */
function parseReviewBody(body: unknown): ReviewPayload | { error: string } {
  if (typeof body !== "object" || body === null) return { error: "Invalid request body" };
  const record = body as { rating?: unknown; review?: unknown };

  let rating: number | null = null;
  if (record.rating !== undefined && record.rating !== null) {
    if (typeof record.rating !== "number" || !Number.isInteger(record.rating) || record.rating < 1 || record.rating > 5) {
      return { error: "rating must be a whole number from 1 to 5" };
    }
    rating = record.rating;
  }

  let review = "";
  if (record.review !== undefined && record.review !== null) {
    if (typeof record.review !== "string") return { error: "review must be text" };
    review = record.review.trim();
    if (review.length > MAX_REVIEW) return { error: `review must be at most ${MAX_REVIEW} characters` };
  }

  return { rating, review };
}

async function loadReview(
  db: ReturnType<typeof createAuthenticatedClient>,
  userId: string,
  itemId: string
) {
  const [{ data: item, error: itemError }, { data: notes, error: noteError }] = await Promise.all([
    db.from("library_items").select("id, user_rating").eq("id", itemId).eq("user_id", userId).maybeSingle(),
    db
      .from("item_notes")
      .select("id, content, updated_at")
      .eq("library_item_id", itemId)
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1),
  ]);
  return { item, itemError, note: notes?.[0] ?? null, noteError };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const db = createAuthenticatedClient(user.token);
  const { item, itemError, note, noteError } = await loadReview(db, user.id, id);

  if (itemError || noteError) {
    return NextResponse.json({ detail: "Could not load the review." }, { status: 500 });
  }
  if (!item) return NextResponse.json({ detail: "Library item not found" }, { status: 404 });

  const rating = typeof item.user_rating === "number" ? Math.round(item.user_rating / 2) : null;
  return NextResponse.json({ rating, review: note?.content ?? "", updated_at: note?.updated_at ?? null });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ detail: "Invalid request body" }, { status: 400 });
  }

  const parsed = parseReviewBody(raw);
  if ("error" in parsed) return NextResponse.json({ detail: parsed.error }, { status: 422 });

  const db = createAuthenticatedClient(user.token);
  const { item } = await loadReview(db, user.id, id);
  if (!item) return NextResponse.json({ detail: "Library item not found" }, { status: 404 });

  const { error: ratingError } = await db
    .from("library_items")
    .update({ user_rating: parsed.rating === null ? null : parsed.rating * 2, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id);
  if (ratingError) {
    console.error("[Review] Rating write failed", ratingError.code ?? "unknown");
    return NextResponse.json({ detail: "Could not save the rating." }, { status: 500 });
  }

  const { data: existing } = await db
    .from("item_notes")
    .select("id")
    .eq("library_item_id", id)
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(1);

  const noteId = existing?.[0]?.id as string | undefined;
  const noteWrite = noteId
    ? await db.from("item_notes").update({ content: parsed.review }).eq("id", noteId).eq("user_id", user.id)
    : await db.from("item_notes").insert({ library_item_id: id, user_id: user.id, content: parsed.review });

  if (noteWrite.error) {
    console.error("[Review] Note write failed", noteWrite.error.code ?? "unknown");
    return NextResponse.json({ detail: "Could not save the review." }, { status: 500 });
  }

  return NextResponse.json({ rating: parsed.rating, review: parsed.review, updated_at: new Date().toISOString() });
}
