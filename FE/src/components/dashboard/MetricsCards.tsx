import React from "react";
import { BookOpen, CheckCircle2, Bookmark, Clock } from "lucide-react";

interface MetricsCardsProps {
  totalItems: number;
  wantToConsume: number;
  consuming: number;
  completed: number;
}

export function MetricsCards({
  totalItems,
  wantToConsume,
  consuming,
  completed,
}: MetricsCardsProps) {
  const cards = [
    { title: "Saved", value: totalItems, subtitle: "In your library", icon: BookOpen, tone: "text-[var(--primary)]" },
    { title: "Up next", value: wantToConsume, subtitle: "Saved for later", icon: Bookmark, tone: "text-stone-500" },
    { title: "In progress", value: consuming, subtitle: "Active now", icon: Clock, tone: "text-sky-600" },
    { title: "Finished", value: completed, subtitle: "Completed", icon: CheckCircle2, tone: "text-emerald-600" },
  ];

  return (
    <section aria-labelledby="library-overview-title">
      <h2 id="library-overview-title" className="mm-section-title mb-2.5">
        Library at a glance
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ title, value, subtitle, icon: Icon, tone }) => (
          <div
            key={title}
            className="mm-surface flex min-w-0 items-start justify-between gap-3 px-4 py-3.5"
          >
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500">
                {title}
              </dt>
              <dd className="mt-2 text-[1.6rem] font-semibold leading-none tracking-[-0.03em] tabular-nums text-stone-900">
                {value}
              </dd>
              <dd className="mt-1.5 text-[11.5px] leading-snug text-stone-500">{subtitle}</dd>
            </div>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-stone-50 ring-1 ring-stone-200/70">
              <Icon aria-hidden="true" className={`size-4 ${tone}`} />
            </span>
          </div>
        ))}
      </dl>
    </section>
  );
}
