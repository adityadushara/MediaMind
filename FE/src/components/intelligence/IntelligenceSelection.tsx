"use client";

import { useEffect, useState } from "react";
import { getLibraryItems } from "@/lib/api";
import type { LibraryItem } from "@/types";

export type SelectableItem = Pick<LibraryItem, "id" | "title" | "creator" | "content_type">;

export function IntelligenceSelection({ selected, limit, onChange }: {
  selected: SelectableItem[];
  limit: number;
  onChange: (items: SelectableItem[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; items: SelectableItem[] | null } | null>(null);
  const key = `${revision}:${query.trim()}`;

  useEffect(() => {
    let current = true;
    const search = query.trim() || undefined;
    const timeout = window.setTimeout(() => {
      void Promise.all(["verified", "manual_entry"].map((verification_status) => (
        getLibraryItems({ verification_status, search, limit: 12 })
      ))).then((pages) => {
        if (!current) return;
        const unique = new Map<string, SelectableItem>();
        for (const { items } of pages) {
          for (const { id, title, creator, content_type } of items) {
            unique.set(id, { id, title, creator, content_type });
          }
        }
        setResult({ key, items: [...unique.values()].sort((a, b) => a.title.localeCompare(b.title)) });
      }).catch(() => {
        if (current) setResult({ key, items: null });
      });
    }, 220);
    return () => { current = false; window.clearTimeout(timeout); };
  }, [key, query]);

  return (
    <div className="space-y-3">
      <label className="grid gap-1 text-sm font-medium">Find eligible saved items
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} maxLength={160} className="w-full rounded-lg border border-stone-300 px-3 py-2.5" />
      </label>
      {selected.length > 0 && (
        <ul aria-label="Selected items" className="flex flex-wrap gap-2">
          {selected.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => onChange(selected.filter(({ id }) => id !== item.id))} className="rounded-lg bg-[var(--primary-soft)] px-3 py-2 text-sm font-medium text-[var(--primary-hover)]" aria-label={`Remove ${item.title}`}>
                {item.title} ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {result?.key !== key ? <p role="status" className="text-sm text-stone-600">Finding eligible items…</p> :
        result.items === null ? (
          <div className="text-sm text-rose-800">
            <p role="alert">Couldn’t load eligible items.</p>
            <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-2 underline">Retry</button>
          </div>
        ) : result.items.length === 0 ? (
          <p className="text-sm text-stone-600">No verified or manually added items match this search.</p>
        ) : (
          <ul aria-label="Eligible saved items" className="max-h-52 divide-y divide-stone-200 overflow-auto rounded-lg border border-stone-200">
            {result.items.map((item) => {
              const alreadySelected = selected.some(({ id }) => id === item.id);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={alreadySelected}
                    disabled={!alreadySelected && limit > 1 && selected.length >= limit}
                    onClick={() => onChange(alreadySelected
                      ? selected.filter(({ id }) => id !== item.id)
                      : limit === 1 ? [item] : [...selected, item])}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--primary)] aria-pressed:bg-[var(--primary-soft)] disabled:opacity-50"
                  >
                    <span className="font-medium">{item.title}</span>
                    <span className="ml-2 text-xs text-stone-600">{item.creator || item.content_type.replaceAll("_", " ")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
