import { NextRequest, NextResponse, after } from "next/server";
import { getAuthUser } from "@/lib/server/auth";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";
import { processJob } from "@/lib/server/processJob";
import { redactInlineDataUrls } from "@/lib/server/storage";

/**
 * A serverless run has at most 60s. If a worker is killed before it can
 * update the job (cold start, provider timeout, platform limit), the job stays
 * "processing" forever and the UI offers no retry. Recover such jobs when the
 * list is read so the user can retry instead of being stuck.
 */
const STALE_PROCESSING_MS = 3 * 60 * 1000;
const STALE_MESSAGE =
  "Processing did not finish within the server time limit. Retry to run it again; the original screenshot is preserved.";

/**
 * Jobs that failed for a reason another run can plausibly clear are retried
 * automatically: a retired model (for example the former `gemini-2.5-flash`
 * 404), or a provider blip (quota, rate limit, high demand, timeout).
 * Bounded by the job's retry budget so a permanent failure cannot loop.
 */
const RETRYABLE_FAILURE_PATTERN =
  /no longer available|models\/gemini-2\.\d|unsupported model|temporarily unavailable|high demand|rate limit|quota|overloaded|timed out|timeout|503|429/i;

interface JobRow {
  id: string;
  source_asset_id?: string | null;
  status?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  error_message?: string | null;
  retry_count?: number | null;
  max_retries?: number | null;
}

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const db = createAuthenticatedClient(user.token);
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  let query = db
    .from("processing_jobs")
    .select("*, source_assets(*)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data: jobs, error } = await query;
  if (error) {
    console.error("[API] Unexpected provider error", error?.code ?? "unknown");
    return NextResponse.json({ detail: "Request failed. Please try again." }, { status: 500 });
  }

  const now = Date.now();
  const rows = (jobs || []) as JobRow[];
  const timestamp = new Date().toISOString();

  const stale = rows.filter(
    (job) =>
      ((job.status === "processing" &&
        job.updated_at &&
        now - new Date(job.updated_at).getTime() > STALE_PROCESSING_MS) ||
        (job.status === "queued" &&
          job.created_at &&
          now - new Date(job.created_at).getTime() > STALE_PROCESSING_MS)) &&
      Boolean(job.updated_at || job.created_at)
  );

  if (stale.length > 0) {
    await Promise.all(
      stale.map((job) =>
        db
          .from("processing_jobs")
          .update({
            status: "failed",
            error_message: STALE_MESSAGE,
            updated_at: timestamp,
          })
          .eq("id", job.id)
          .eq("user_id", user.id)
      )
    );

    const staleAssetIds = stale
      .map((job) => job.source_asset_id)
      .filter((assetId): assetId is string => Boolean(assetId));
    if (staleAssetIds.length > 0) {
      const { data: links } = await db
        .from("item_sources")
        .select("library_item_id")
        .in("source_asset_id", staleAssetIds);
      const itemIds = (links || [])
        .map((row: { library_item_id?: string | null }) => row.library_item_id)
        .filter((itemId): itemId is string => Boolean(itemId));
      if (itemIds.length > 0) {
        await db
          .from("library_items")
          .update({
            verification_status: "needs_review",
            overview: STALE_MESSAGE,
            updated_at: timestamp,
          })
          .in("id", itemIds)
          .eq("user_id", user.id)
          .eq("verification_status", "unverified");
      }
    }
  }

  const retryable = rows.filter(
    (job) =>
      job.status === "failed" &&
      RETRYABLE_FAILURE_PATTERN.test(job.error_message || "") &&
      (job.retry_count ?? 0) < (job.max_retries ?? 3) &&
      job.updated_at &&
      now - Date.parse(job.updated_at) >= Math.min(5000 * 2 ** Math.min(job.retry_count ?? 0, 6), 300000)
  );

  const retried = new Set<string>();
  if (retryable.length > 0) {
    await Promise.all(
      retryable.map(async (job) => {
        const { data: queued } = await db
          .from("processing_jobs")
          .update({
            status: "queued",
            retry_count: (job.retry_count || 0) + 1,
            error_message: null,
            updated_at: timestamp,
          })
          .eq("id", job.id)
          .eq("user_id", user.id)
          .eq("status", "failed")
          .eq("retry_count", job.retry_count ?? 0)
          .select("id")
          .maybeSingle();
        if (queued) retried.add(queued.id);
      })
    );

    after(async () => {
      for (const id of retried) {
        try {
          await processJob(id, user.token);
        } catch (err) {
          console.error(`Auto-retry error for job ${id}:`, err);
        }
      }
    });
  }

  const staleIds = new Set(stale.map((job) => job.id));
  const normalized = rows.map((job) => {
    if (staleIds.has(job.id)) {
      return { ...job, status: "failed", error_message: STALE_MESSAGE };
    }
    if (retried.has(job.id)) {
      return { ...job, status: "queued", error_message: null, retry_count: (job.retry_count ?? 0) + 1 };
    }
    return job;
  });

  return NextResponse.json(redactInlineDataUrls(normalized));
}
