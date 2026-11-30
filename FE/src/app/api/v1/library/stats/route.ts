import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import type { ConsumptionStatus } from "@/types";

const consumptionStatuses: ConsumptionStatus[] = [
  "want_to_consume", "consuming", "completed", "on_hold", "dropped",
];

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });

  const db = createAuthenticatedClient(user.token);
  const ownItems = () => db.from("library_items")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id);

  const [total, needsReview, unverified, ...counts] = await Promise.all([
    ownItems(),
    ownItems().eq("verification_status", "needs_review"),
    ownItems().eq("verification_status", "unverified"),
    ...consumptionStatuses.map((status) => ownItems().eq("consumption_status", status)),
  ]);
  if ([total, needsReview, unverified, ...counts].some((result) => result.error || result.count === null)) {
    return NextResponse.json({ detail: "Could not load library totals" }, { status: 500 });
  }

  return NextResponse.json({
    total: total.count,
    by_status: Object.fromEntries(consumptionStatuses.map((status, i) => [status, counts[i].count])),
    needs_review: needsReview.count,
    unverified: unverified.count,
  });
}
