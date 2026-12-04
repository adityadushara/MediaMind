import React from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Plus, Search } from "lucide-react";
import type { ConsumptionStatus, LibraryItem } from "@/types";
import { coverSrc } from "@/lib/cover";

interface RecentActivityProps {
  items: LibraryItem[];
  onOpenUpload: () => void;
  searchTerm?: string;
}

const consumptionLabels: Record<ConsumptionStatus, string> = {
  want_to_consume: "Up next",
  consuming: "In progress",
  completed: "Finished",
  on_hold: "On hold",
  dropped: "Dropped",
};

function monogram(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[1][0]}`).toUpperCase();
}

export function RecentActivity({ items, onOpenUpload, searchTerm }: RecentActivityProps) {
  const EmptyIcon = searchTerm ? Search : BookOpen;
  const visible = items.slice(0, 6);

  return (
    <section aria-labelledby="recent-activity-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="recent-activity-title" className="mm-section-title">
            Recent additions
          </h2>
          <p className="mm-caption mt-0.5">The latest items saved to your library.</p>
        </div>
        <Link
          href="/library"
          className="inline-flex items-center gap-1 rounded-md text-[12.5px] font-semibold text-[var(--primary)] transition-colors hover:text-[var(--primary-hover)]"
        >
          View library
          <ArrowUpRight aria-hidden="true" className="size-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="mm-empty">
          <span className="grid size-11 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary)]">
            <EmptyIcon aria-hidden="true" className="size-5" />
          </span>
          <h3 className="text-base font-semibold">
            {searchTerm ? "No recent matches" : "Start with a screenshot"}
          </h3>
          <p role={searchTerm ? "status" : undefined} className="max-w-sm text-sm wrap-anywhere text-stone-600">
            {searchTerm
              ? <>Nothing recent matches &ldquo;{searchTerm}&rdquo;. Try searching the full library or clearing the search field.</>
              : "Save a book cover, a video you want to watch, or a film someone recommended."}
          </p>
          {!searchTerm && (
            <button type="button" onClick={onOpenUpload} className="mm-primary mt-1">
              <Plus aria-hidden="true" className="size-4" />
              Add first screenshot
            </button>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {visible.map((item) => {
            const cover = coverSrc(item.cover_image_url);
            const label = consumptionLabels[item.consumption_status] ?? "Up next";

            return (
              <li key={item.id} className="min-w-0">
                <Link
                  href={`/library/${encodeURIComponent(item.id)}`}
                  className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
                >
                  <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-stone-200 bg-gradient-to-br from-stone-50 to-stone-100 shadow-[var(--shadow-xs)] transition-shadow duration-200 group-hover:shadow-[var(--shadow-md)]">
                    {cover ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={cover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-lg font-semibold tracking-wide text-stone-400">
                        {monogram(item.title)}
                      </span>
                    )}
                    <span className="absolute inset-x-1.5 bottom-1.5 truncate rounded-md bg-stone-900/75 px-1.5 py-0.5 text-[10px] font-semibold text-white opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100">
                      {label}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-[12.5px] font-semibold leading-snug text-stone-800 group-hover:text-[var(--primary-hover)]">
                    {item.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-stone-500">
                    {[item.creator || "Unknown creator", item.release_year].filter(Boolean).join(" · ")}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
