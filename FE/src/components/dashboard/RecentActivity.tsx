import React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  Film,
  GraduationCap,
  Mail,
  Newspaper,
  Plus,
  Podcast,
  Search,
  Tv,
  Video,
} from "lucide-react";
import type { ConsumptionStatus, ContentType, LibraryItem } from "@/types";

interface RecentActivityProps {
  items: LibraryItem[];
  onOpenUpload: () => void;
  searchTerm?: string;
}

const contentTypes = {
  book: { icon: BookOpen, label: "Book", tone: "bg-[#eeecff] text-[#5344dc]" },
  documentary: { icon: Film, label: "Documentary", tone: "bg-teal-50 text-teal-700" },
  movie: { icon: Film, label: "Movie", tone: "bg-violet-50 text-violet-700" },
  tv_show: { icon: Tv, label: "TV show", tone: "bg-blue-50 text-blue-700" },
  youtube_video: { icon: Video, label: "YouTube", tone: "bg-rose-50 text-rose-700" },
  podcast: { icon: Podcast, label: "Podcast", tone: "bg-sky-50 text-sky-700" },
  course: { icon: GraduationCap, label: "Course", tone: "bg-emerald-50 text-emerald-700" },
  article: { icon: Newspaper, label: "Article", tone: "bg-stone-100 text-stone-700" },
  newsletter: { icon: Mail, label: "Newsletter", tone: "bg-sky-50 text-sky-700" },
  other: { icon: BookOpen, label: "Media", tone: "bg-stone-100 text-stone-700" },
} satisfies Record<ContentType, { icon: typeof BookOpen; label: string; tone: string }>;

const consumptionStates: Record<ConsumptionStatus, { label: string; tone: string }> = {
  want_to_consume: { label: "Up next", tone: "bg-stone-100 text-stone-700" },
  consuming: { label: "In progress", tone: "bg-blue-50 text-blue-700" },
  completed: { label: "Finished", tone: "bg-emerald-50 text-emerald-700" },
  on_hold: { label: "On hold", tone: "bg-stone-100 text-stone-700" },
  dropped: { label: "Dropped", tone: "bg-stone-100 text-stone-700" },
};

export function RecentActivity({ items, onOpenUpload, searchTerm }: RecentActivityProps) {
  const EmptyIcon = searchTerm ? Search : BookOpen;

  return (
    <section aria-labelledby="recent-activity-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 id="recent-activity-title" className="text-lg font-semibold tracking-tight">Recent additions</h2>
          <p className="mt-0.5 text-sm text-stone-600">The latest items saved to your library.</p>
        </div>
        <Link
          href="/library"
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 text-sm font-semibold text-[#4939bd] transition-colors hover:border-[#ded9fa] hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
        >
          View library
          <ArrowUpRight aria-hidden="true" className="size-4" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-stone-300 bg-white px-5 py-8 text-center sm:py-10">
          <span className="grid size-11 place-items-center rounded-xl bg-[#eeecff] text-[#5344dc]">
            <EmptyIcon aria-hidden="true" className="size-5" />
          </span>
          <h3 className="mt-3 text-base font-semibold">
            {searchTerm ? "No recent matches" : "Start with a screenshot"}
          </h3>
          <p role={searchTerm ? "status" : undefined} className="mt-1 max-w-sm text-sm wrap-anywhere text-stone-600">
            {searchTerm
              ? <>Nothing recent matches &ldquo;{searchTerm}&rdquo;. Try searching the full library or clearing the search field.</>
              : "Save a book cover, a video you want to watch, or a film someone recommended."}
          </p>
          {!searchTerm && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="mt-4 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-[#ded9fa] bg-[#f5f3ff] px-3 text-sm font-semibold text-[#4939bd] transition-colors hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
            >
              <Plus aria-hidden="true" className="size-4" />
              Add First Screenshot
            </button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
          {items.map((item) => {
            const { icon: Icon, label, tone } = contentTypes[item.content_type] ?? contentTypes.other;
            const status = consumptionStates[item.consumption_status] ?? consumptionStates.want_to_consume;

            return (
              <li key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span className={`grid size-10 self-start place-items-center rounded-lg sm:self-center ${tone}`}>
                  <Icon aria-hidden="true" className="size-[18px]" />
                </span>
                <div className="min-w-0">
                  <Link
                    href={`/library/${encodeURIComponent(item.id)}`}
                    className="block w-fit max-w-full truncate rounded-sm text-sm font-semibold hover:text-[#4939bd] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-0.5 truncate text-xs text-stone-600">
                    {[label, item.subcategory, item.creator || "Unknown creator", item.release_year].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 sm:col-start-3 sm:justify-end">
                  <span className={`rounded-md px-2 py-1 text-[11px] font-semibold ${status.tone}`}>{status.label}</span>
                  {item.direct_url && (
                    <a
                      href={item.direct_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open link for ${item.title} (opens in a new tab)`}
                      className="inline-flex min-h-8 items-center gap-1 rounded-sm text-xs font-semibold text-[#4939bd] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
                    >
                      Open link
                      <ExternalLink aria-hidden="true" className="size-3" />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
