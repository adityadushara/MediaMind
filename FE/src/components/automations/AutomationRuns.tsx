"use client";

import { useEffect, useState } from "react";
import { getAutomationRuns } from "@/lib/api";
import { formatDateTime } from "@/lib/automations";
import type { AutomationRunPage, AutomationRunStatus } from "@/types/automations";
import { NewsPagination } from "@/components/news/NewsPagination";

const STATUS_LABELS: Record<AutomationRunStatus, string> = {
  succeeded: "Succeeded",
  failed: "Failed",
  skipped: "Skipped",
};

const STATUS_STYLES: Record<AutomationRunStatus, string> = {
  succeeded: "bg-emerald-50 text-emerald-800",
  failed: "bg-rose-50 text-rose-800",
  skipped: "bg-stone-100 text-stone-700",
};

export function RunStatusPill({ status }: { status: AutomationRunStatus }) {
  return (
    <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status] ?? STATUS_STYLES.skipped}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function AutomationRuns({ ruleId }: { ruleId: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ page: number; data: AutomationRunPage | null }>();
  const [retry, setRetry] = useState(0);
  const settled = result?.page === page;
  const data = settled ? result.data : null;

  useEffect(() => {
    const controller = new AbortController();
    void getAutomationRuns(ruleId, page, controller.signal)
      .then((runs) => { if (!controller.signal.aborted) setResult({ page, data: runs }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ page, data: null }); });
    return () => controller.abort();
  }, [ruleId, page, retry]);

  return (
    <section aria-label="Run history" className="mt-3 rounded-xl bg-stone-50 p-3">
      {!settled ? <p role="status" className="text-sm text-stone-600">Loading run history…</p> : !data ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-rose-800">Couldn’t load run history.</p>
          <button type="button" className="mm-secondary" onClick={() => {
            setResult(undefined);
            setRetry((value) => value + 1);
          }}>Retry run history</button>
        </div>
      ) : data.items.length === 0 ? (
        <p className="text-sm text-stone-600">No runs yet.</p>
      ) : (
        <>
          <ol aria-label="Runs" className="space-y-2">
            {data.items.map((run) => (
              <li key={run.id} className="rounded-lg border border-stone-200 bg-white p-2.5 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <RunStatusPill status={run.status} />
                  <span className="text-stone-700">Scheduled {formatDateTime(run.scheduled_for) ?? "date unavailable"}</span>
                </p>
                {run.detail && <p className="mt-1 wrap-anywhere text-stone-700">{run.detail}</p>}
                <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-stone-600">
                  <span>Started {formatDateTime(run.started_at) ?? "not recorded"}</span>
                  <span>Finished {formatDateTime(run.finished_at) ?? "not recorded"}</span>
                </p>
              </li>
            ))}
          </ol>
          <NewsPagination label="Run history pages" page={data.page} total={data.total} onPageChange={setPage} />
        </>
      )}
    </section>
  );
}
