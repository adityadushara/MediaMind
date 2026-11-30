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
    {
      title: "Saved items",
      value: totalItems,
      subtitle: "In your personal library",
      icon: BookOpen,
      tone: "bg-[#eeecff] text-[#5344dc]",
    },
    {
      title: "Up next",
      value: wantToConsume,
      subtitle: "Saved for later",
      icon: Bookmark,
      tone: "bg-stone-100 text-stone-600",
    },
    {
      title: "In progress",
      value: consuming,
      subtitle: "Reading, watching, or listening",
      icon: Clock,
      tone: "bg-blue-50 text-blue-700",
    },
    {
      title: "Finished",
      value: completed,
      subtitle: "Marked complete",
      icon: CheckCircle2,
      tone: "bg-emerald-50 text-emerald-700",
    },
  ];

  return (
    <section aria-labelledby="library-overview-title">
      <h2 id="library-overview-title" className="mb-3 text-lg font-semibold tracking-tight">
        Library at a glance
      </h2>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map(({ title, value, subtitle, icon: Icon, tone }) => (
          <div key={title} className="min-w-0 rounded-xl border border-stone-200 bg-white p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}>
                <Icon aria-hidden="true" className="size-4" />
              </span>
              <dt className="text-sm font-semibold leading-tight">{title}</dt>
            </div>
            <dd className="mt-3 text-[2rem] leading-none font-semibold tracking-tighter tabular-nums">{value}</dd>
            <dd className="mt-1.5 text-xs leading-snug text-stone-600">{subtitle}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
