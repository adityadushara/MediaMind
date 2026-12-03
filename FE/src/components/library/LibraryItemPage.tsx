"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { ItemEvidence, formatItemDate } from "./ItemEvidence";
import { ItemOrganization } from "./ItemOrganization";
import { ApiResponseError, getLibraryItemDetail, supportsIntelligence, updateLibraryItem, verifyLibraryItem } from "@/lib/api";
import { describeDirectLink } from "@/lib/links";
import { isTextCapture } from "@/lib/textCapture";
import type { ConsumptionStatus, LibraryItemDetail } from "@/types";

const statuses: Record<ConsumptionStatus, string> = {
  want_to_consume: "Want to consume",
  consuming: "Currently consuming",
  completed: "Completed",
  on_hold: "On hold",
  dropped: "Dropped",
};

const verificationLabels: Record<string, string> = {
  verified: "Verified by you",
  manual_entry: "Manually added",
  auto_accepted: "AI match · not verified by you",
  needs_review: "Unconfirmed match",
  unverified: "Unverified",
};

const control = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-stone-200 px-3 text-sm font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc] disabled:opacity-60";

export function LibraryItemPage({ id }: { id: string }) {
  const [item, setItem] = useState<LibraryItemDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    let current = true;
    // Never leave the page on a silent spinner: offer a retry early and give up
    // on a stalled request instead of waiting forever.
    const slowTimer = window.setTimeout(() => { if (current) setSlow(true); }, 6000);
    const failTimer = window.setTimeout(() => { if (current) setState("error"); }, 25000);
    void getLibraryItemDetail(id).then((data) => {
      if (!current) return;
      setItem(data);
      setSlow(false);
      setState("ready");
    }).catch((error: unknown) => {
      if (!current) return;
      setSlow(false);
      setState(error instanceof ApiResponseError && error.status === 404 ? "missing" : "error");
    });
    return () => {
      current = false;
      window.clearTimeout(slowTimer);
      window.clearTimeout(failTimer);
    };
  }, [id, attempt]);

  async function save(status?: ConsumptionStatus) {
    if (!item || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = status === undefined
        ? await verifyLibraryItem(id)
        : await updateLibraryItem(id, { consumption_status: status });
      setItem((previous) => previous && {
        ...previous,
        consumption_status: updated.consumption_status,
        verification_status: updated.verification_status,
        updated_at: updated.updated_at,
      });
      setFeedback({ text: status === undefined ? "Marked as verified." : "Status saved.", error: false });
    } catch {
      setFeedback({ text: "Couldn’t save the change. Try again.", error: true });
    } finally {
      setSaving(false);
    }
  }

  const directUrl = item?.direct_url && /^https?:\/\//i.test(item.direct_url) ? item.direct_url : null;

  return (
    <div className="flex min-h-dvh bg-[#f6f7fb] text-[#181b31]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:p-8">
          <Link href="/library" className={control}><ArrowLeft aria-hidden="true" className="size-4" /> Back to library</Link>
          {state === "loading" && (
            <div className="flex flex-wrap items-center gap-3" role="status">
              <span className="flex items-center gap-2 text-sm text-stone-600">
                <span className="size-4 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600" aria-hidden="true" />
                Loading saved item…
              </span>
              {slow && (
                <button type="button" className={control} onClick={() => { setSlow(false); setAttempt((value) => value + 1); }}>
                  Taking too long — retry
                </button>
              )}
            </div>
          )}
          {state === "missing" && (
            <section className="rounded-xl border border-stone-200 bg-white p-6">
              <h1 className="text-xl font-semibold">Saved item not found</h1>
              <p className="mt-2 text-sm text-stone-600">It may have been removed or may belong to another account.</p>
            </section>
          )}
          {state === "error" && (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-white p-6">
              <p role="alert">Couldn’t load this saved item.</p>
              <button type="button" className={control} onClick={() => { setState("loading"); setAttempt((value) => value + 1); }}>Retry</button>
            </div>
          )}
          {state === "ready" && item && (
            <>
              <section className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5 sm:p-7">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#4939bd]">
                  {[item.content_type.replaceAll("_", " "), item.subcategory].filter(Boolean).join(" · ")}
                </p>
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight wrap-anywhere sm:text-4xl">{item.title}</h1>
                  <p className="mt-1 text-sm text-stone-600">{[item.creator, item.release_year].filter(Boolean).join(" · ") || "Creator not recorded"}</p>
                </div>
                {item.overview && (
                  <div className="max-w-prose">
                    {isTextCapture(item.content_type, item.subcategory) && <h2 className="mb-1 font-semibold">Note</h2>}
                    <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed text-stone-700">{item.overview}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid text-xs font-semibold text-stone-600">
                    Consumption status
                    <select value={item.consumption_status} disabled={saving} onChange={(event) => void save(event.target.value as ConsumptionStatus)} className={control}>
                      {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <Link href={`/library?edit=${encodeURIComponent(id)}`} className={control}>Edit metadata</Link>
                  {supportsIntelligence && (item.verification_status === "verified" || item.verification_status === "manual_entry") && (
                    <Link href={`/intelligence?item=${encodeURIComponent(id)}`} className={control}>Summarize saved item</Link>
                  )}
                  {directUrl && (
                    <a href={directUrl} target="_blank" rel="noopener noreferrer" className={control}>
                      {describeDirectLink(directUrl, "Open source link").label}<ExternalLink aria-hidden="true" className="size-4" />
                    </a>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 pt-3">
                  <p className="text-sm text-stone-700">{verificationLabels[item.verification_status] || "Verification status unavailable"}</p>
                  {(item.verification_status === "needs_review" || item.verification_status === "auto_accepted") && (
                    <button type="button" className={control} disabled={saving} onClick={() => void save()}>
                      Confirm match
                    </button>
                  )}
                </div>
                {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-sm text-rose-700" : "text-sm text-emerald-700"}>{feedback.text}</p>}
              </section>
              <ItemEvidence item={item} />
              <ItemOrganization item={item} onSaved={(organization) => setItem((current) => current && { ...current, ...organization })} />
              <details className="rounded-xl border border-stone-200 bg-white p-5">
                <summary className="cursor-pointer list-none font-semibold">Saved item record</summary>
                <dl className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
                  <div><dt className="font-medium">Added</dt><dd className="text-stone-600">{formatItemDate(item.created_at)}</dd></div>
                  <div><dt className="font-medium">Last updated</dt><dd className="text-stone-600">{formatItemDate(item.updated_at)}</dd></div>
                </dl>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
