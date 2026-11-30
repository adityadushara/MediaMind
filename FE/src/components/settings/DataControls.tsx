"use client";

import { useState } from "react";
import { clearCachedNewsArticles, clearNotifications, deleteAllNewsBriefings } from "@/lib/api";
import { ConfirmModal } from "@/components/ui/ConfirmModal";

type ControlKey = "briefings" | "articles" | "notifications";

const CONTROLS: {
  key: ControlKey;
  title: string;
  button: string;
  confirmTitle: string;
  confirmText: string;
  noun: [string, string];
}[] = [
  {
    key: "briefings",
    title: "Delete all briefings",
    button: "Delete all briefings",
    confirmTitle: "Delete all briefings",
    confirmText: "Delete briefings",
    noun: ["briefing", "briefings"],
  },
  {
    key: "articles",
    title: "Clear cached articles",
    button: "Clear cached articles",
    confirmTitle: "Clear cached articles",
    confirmText: "Clear articles",
    noun: ["cached article", "cached articles"],
  },
  {
    key: "notifications",
    title: "Clear notifications",
    button: "Clear notifications",
    confirmTitle: "Clear notifications",
    confirmText: "Clear all notifications",
    noun: ["notification", "notifications"],
  },
];

export function DataControls() {
  const [confirming, setConfirming] = useState<ControlKey | null>(null);
  const [pending, setPending] = useState<ControlKey | null>(null);
  const [includeSaved, setIncludeSaved] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function run(control: (typeof CONTROLS)[number]) {
    setPending(control.key);
    setError("");
    setNotice("");
    try {
      const { deleted } = control.key === "briefings"
        ? await deleteAllNewsBriefings()
        : control.key === "articles"
          ? await clearCachedNewsArticles(includeSaved)
          : await clearNotifications();
      setNotice(`Deleted ${deleted} ${deleted === 1 ? control.noun[0] : control.noun[1]}.`);
      setConfirming(null);
    } catch {
      setError(`Couldn’t ${control.title.toLowerCase()}. Try again.`);
    } finally {
      setPending(null);
    }
  }

  const active = CONTROLS.find((control) => control.key === confirming) ?? null;

  return (
    <section aria-labelledby="settings-data-title" className="mm-surface p-4 sm:p-5">
      <h2 id="settings-data-title" className="text-lg font-semibold">Data controls</h2>
      <p className="mt-1 text-sm text-stone-600">Remove stored briefings, cached articles, or notifications. Each action asks for confirmation.</p>
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-2.5 text-sm text-emerald-900">{notice}</p>}
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">{error}</p>}
      <ul className="mt-3 divide-y divide-stone-100">
        {CONTROLS.map((control) => (
          <li key={control.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{control.title}</p>
              <p className="text-xs text-stone-600">
                {control.key === "briefings"
                  ? "Removes every briefing saved to your account. Articles stay."
                  : control.key === "articles"
                    ? "Removes cached articles. Saved articles are kept unless you include them."
                    : "Removes every notification from your inbox."}
              </p>
            </div>
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => {
                setNotice("");
                setError("");
                setConfirming(control.key);
              }}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-rose-200 bg-white px-3 text-sm font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending === control.key ? "Working…" : control.button}
            </button>
          </li>
        ))}
      </ul>

      <ConfirmModal
        isOpen={active !== null}
        onClose={() => setConfirming(null)}
        onConfirm={() => { if (active) return run(active); }}
        title={active?.confirmTitle ?? ""}
        description={active && (
          <>
            <span className="block">
              {active.key === "briefings" && "Every briefing in your account is deleted. Collected articles and saved sources stay."}
              {active.key === "notifications" && "Every notification is deleted. This cannot be undone."}
              {active.key === "articles" && "Cached articles are deleted. Saved articles are kept unless you include them."}
            </span>
            {active.key === "articles" && (
              <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-medium text-stone-800">
                <input
                  type="checkbox"
                  className="size-4 accent-rose-600"
                  checked={includeSaved}
                  onChange={(event) => setIncludeSaved(event.target.checked)}
                />
                Include saved articles
              </label>
            )}
          </>
        )}
        confirmText={active?.confirmText}
        isLoading={pending !== null}
      />
    </section>
  );
}
