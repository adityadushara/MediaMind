import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";

const MAX_DISPLAY_NAME = 60;

interface ProfileRow {
  id: string;
  display_name: string | null;
  created_at: string | null;
}

/**
 * The signed-in person's own profile.
 *
 * Only the display name is stored here; email and password live in Supabase
 * Auth and are changed through the client SDK. RLS on `profiles` already scopes
 * every row to `auth.uid()`, so this route never accepts a user id from the
 * caller.
 */
export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { data, error } = await db
    .from("profiles")
    .select("id, display_name, created_at")
    .eq("id", user.id)
    .maybeSingle<ProfileRow>();

  if (error) {
    console.error("[Profile] Read failed", error.code ?? "unknown");
    return NextResponse.json({ detail: "Could not load your profile." }, { status: 500 });
  }

  if (!data) {
    // A row is created on first visit so the profile never reads as missing.
    const { error: insertError } = await db.from("profiles").insert({ id: user.id });
    if (insertError) {
      console.error("[Profile] Bootstrap failed", insertError.code ?? "unknown");
    }
  }

  return NextResponse.json({
    id: user.id,
    email: user.email ?? null,
    display_name: data?.display_name ?? null,
    created_at: data?.created_at ?? null,
  });
}

export async function PATCH(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ detail: "Invalid request body" }, { status: 400 });
  }

  const rawName = (body as { display_name?: unknown })?.display_name;
  if (typeof rawName !== "string") {
    return NextResponse.json({ detail: "display_name must be a string" }, { status: 422 });
  }
  const displayName = rawName.trim().replace(/\s+/g, " ");
  if (displayName.length === 0 || displayName.length > MAX_DISPLAY_NAME) {
    return NextResponse.json(
      { detail: `Display name must be between 1 and ${MAX_DISPLAY_NAME} characters.` },
      { status: 422 }
    );
  }

  const db = createAuthenticatedClient(user.token);
  const { data, error } = await db
    .from("profiles")
    .upsert({ id: user.id, display_name: displayName }, { onConflict: "id" })
    .select("id, display_name, created_at")
    .maybeSingle<ProfileRow>();

  if (error) {
    console.error("[Profile] Update failed", error.code ?? "unknown");
    return NextResponse.json({ detail: "Could not save your profile." }, { status: 500 });
  }

  return NextResponse.json({
    id: user.id,
    email: user.email ?? null,
    display_name: data?.display_name ?? displayName,
    created_at: data?.created_at ?? null,
  });
}
