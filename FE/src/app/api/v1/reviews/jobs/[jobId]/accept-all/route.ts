import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { acceptCandidate } from "@/lib/server/libraryIngest";
import type { CandidateRecord } from "@/lib/server/libraryIngest";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ jobId: string }> }
) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { jobId } = await params;

  const { data: candidates, error } = await db
    .from("identification_candidates")
    .select("*")
    .eq("job_id", jobId)
    .eq("user_id", user.id)
    .neq("review_status", "accepted");

  if (error) {
    console.error("[API] Unexpected provider error", error?.code ?? "unknown");
    return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
  }

  const createdItems: Array<Record<string, unknown>> = [];
  const failures: Array<{ candidate_id: string; error: string }> = [];

  for (const candidate of candidates || []) {
    try {
      const item = await acceptCandidate(db, user.id, candidate as CandidateRecord);
      if (item) createdItems.push(item);
    } catch (err: unknown) {
      console.error("[Review] Accept-all failed for a candidate", err instanceof Error ? err.name : "unknown");
      failures.push({
        candidate_id: candidate.id,
        error: "This candidate could not be accepted. It stays in review; try again.",
      });
    }
  }

  return NextResponse.json(createdItems, {
    headers:
      failures.length > 0
        ? { "X-Accept-Failures": String(failures.length) }
        : undefined,
  });
}
