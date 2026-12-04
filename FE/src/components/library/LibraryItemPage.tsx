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
import { coverSrc } from "@/lib/cover";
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

const control = "mm-secondary disabled:opacity-60";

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
    <div className="flex min-h-dvh bg-[var(--background)] text-stone-900">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:p-8">
          <Link href="/library" className={control}><ArrowLeft aria-hidden="true" className="size-4" /> Back to library</Link>
          {state === "loading" && (
            <div className="flex flex-wrap items-center gap-3" role="status">
              <span className="flex items-center gap-2 text-sm text-stone-600">
                <span className="size-4 animate-spin rounded-full border-2 border-stone-300 border-t-[var(--primary)]" aria-hidden="true" />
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
              <section className="mm-surface overflow-hidden">
                <div className="flex flex-col gap-5 p-5 sm:flex-row sm:gap-6 sm:p-6">
                  <div className="mx-auto w-36 shrink-0 sm:mx-0 sm:w-44">
                    <div className="aspect-[2/3] overflow-hidden rounded-xl border border-stone-200 bg-gradient-to-br from-stone-50 to-stone-100">
                      {coverSrc(item.cover_image_url) ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={coverSrc(item.cover_image_url)}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="grid h-full w-full place-items-center text-2xl font-semibold text-stone-400">
                          {item.title.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-3">
                    <p className="mm-eyebrow">
                      {[item.content_type.replaceAll("_", " "), item.subcategory].filter(Boolean).join(" · ")}
                    </p>
                    <div>
                      <h1 className="text-[1.7rem] font-semibold leading-tight tracking-[-0.03em] wrap-anywhere sm:text-[2rem]">{item.title}</h1>
                      <p className="mt-1 text-[13px] text-stone-500">{[item.creator, item.release_year].filter(Boolean).join(" · ") || "Creator not recorded"}</p>
                    </div>
                {item.overview && (
                  <div className="max-w-prose">
                    {isTextCapture(item.content_type, item.subcategory) && <h2 className="mb-1 font-semibold">Note</h2>}
                    <p className="whitespace-pre-wrap wrap-anywhere text-[13.5px] leading-relaxed text-stone-600">{item.overview}</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <div className="w-[13.5rem] max-w-full">
                    <label className="sr-only" htmlFor="item-status">Consumption status</label>
                    <select
                      id="item-status"
                      value={item.consumption_status}
                      disabled={saving}
                      onChange={(event) => void save(event.target.value as ConsumptionStatus)}
                      className="mm-field font-semibold"
                    >
                      {Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </div>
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
                    <div className="flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                      <span className="mm-chip">{verificationLabels[item.verification_status] || "Verification status unavailable"}</span>
                      {(item.verification_status === "needs_review" || item.verification_status === "auto_accepted") && (
                        <button type="button" className="mm-primary min-h-9 px-3 text-xs" disabled={saving} onClick={() => void save()}>
                          Confirm match
                        </button>
                      )}
                    </div>
                    {feedback && (
                      <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-[12px] font-medium text-rose-600" : "text-[12px] font-medium text-emerald-600"}>
                        {feedback.text}
                      </p>
                    )}
                  </div>
                </div>
              </section>
              <ItemEvidence item={item} />
              <ItemOrganization item={item} onSaved={(organization) => setItem((current) => current && { ...current, ...organization })} />
              <details className="mm-surface p-5">
                <summary className="cursor-pointer list-none text-[13px] font-semibold text-stone-600">Saved item record</summary>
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
