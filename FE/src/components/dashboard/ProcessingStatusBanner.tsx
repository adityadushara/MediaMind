"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Loader2, ListChecks, ArrowRight, AlertTriangle, RefreshCw } from "lucide-react";
import { ProcessingJob } from "@/types";
import { retryProcessingJob } from "@/lib/api";

interface ProcessingStatusBannerProps {
  jobs: ProcessingJob[];
  pendingReviewCount?: number;
  /** Called after a retry is queued so the dashboard can refresh in place. */
  onRetried?: () => void | Promise<void>;
}

function describeJobError(message?: string | null): string {
  if (!message) {
    return "The original screenshot is preserved. Retry the AI extraction.";
  }
  const lower = message.toLowerCase();
  if (lower.includes("no longer available")) {
    return "The AI model used for this screenshot was retired. Retry to use the current model.";
  }
  if (lower.includes("quota") || lower.includes("rate limit")) {
    return "The AI provider is rate-limited right now. Retry in a moment.";
  }
  if (message.trim().startsWith("{")) {
    return "The AI provider could not process this screenshot. Retry to run it again.";
  }
  return message.length > 220 ? `${message.slice(0, 220)}…` : message;
}

export function ProcessingStatusBanner({
  jobs = [],
  pendingReviewCount = 0,
  onRetried,
}: ProcessingStatusBannerProps) {
  const safeJobs = Array.isArray(jobs) ? jobs : [];
  const activeJobs = safeJobs.filter(
    (j) => j.status === "queued" || j.status === "processing" || j.status === "awaiting_identification"
  );
  const reading = activeJobs.filter((job) => job.status === "processing").length;
  const queued = activeJobs.length - reading;
  const failedJobs = safeJobs.filter((j) => j.status === "failed");
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  if (activeJobs.length === 0 && pendingReviewCount === 0 && failedJobs.length === 0) {
    return null;
  }

  const handleRetry = async () => {
    setIsRetrying(true);
    setRetryError(null);
    try {
      for (const job of failedJobs) {
        await retryProcessingJob(job.id);
      }
      // Refresh in place; a full page reload threw away the app state for a
      // single list update.
      await onRetried?.();
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : "Could not retry processing.");
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <section aria-label="Screenshot processing" className="space-y-2.5">
      {activeJobs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-[#ded9fa] bg-[#f5f3ff] px-4 py-3">
          <div role="status" className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eeecff] text-[#5344dc]">
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            </span>
            <div>
              <p className="text-sm font-semibold">
                {reading > 0
                  ? `Reading ${reading} screenshot${reading === 1 ? "" : "s"}`
                  : `${queued} screenshot${queued === 1 ? "" : "s"} queued`}
              </p>
              <p className="mt-0.5 text-xs text-stone-600">
                {queued > 0
                  ? `${reading > 0 ? `${queued} more waiting` : "Waiting"} for the processing worker.`
                  : "AI is identifying titles and looking up matching links."}
              </p>
            </div>
          </div>
          <Link
            href="/library"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-[#4939bd] hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-[#5344dc]"
          >
            View status
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      )}

      {failedJobs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3">
          <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-100 text-rose-700">
              <AlertTriangle aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-rose-950">
                {failedJobs.length} screenshot{failedJobs.length > 1 ? "s" : ""} could not be processed
              </p>
              <p role={retryError ? "alert" : undefined} className="mt-0.5 text-xs break-words text-rose-800">
                {retryError ||
                  describeJobError(failedJobs[0]?.error_message)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            disabled={isRetrying}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-rose-800 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRetrying ? (
              <Loader2 aria-hidden="true" className="size-3.5 motion-safe:animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" className="size-3.5" />
            )}
            {isRetrying ? "Retrying..." : "Retry processing"}
          </button>
        </div>
      )}

      {pendingReviewCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-stone-200 bg-white px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eeecff] text-[#5344dc]">
              <ListChecks aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold">
                {pendingReviewCount} AI match{pendingReviewCount > 1 ? "es" : ""} need your review
              </p>
              <p className="mt-0.5 text-xs text-stone-600">
                Check them against the preserved screenshot to confirm or correct.
              </p>
            </div>
          </div>
          <Link
            href="/library?verification_status=needs_review"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-[#4939bd] hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-[#5344dc]"
          >
            <span>Review now</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      )}
    </section>
  );
}
