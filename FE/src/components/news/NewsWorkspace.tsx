"use client";

import { useState } from "react";
import { Newspaper } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { supportsNews } from "@/lib/api";
import type { NewsBriefing } from "@/types/news";
import { NewsFeed } from "./NewsFeed";
import { NewsHistory } from "./NewsHistory";

export function NewsWorkspace() {
  const [selection, setSelection] = useState<NewsBriefing | string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-[#14172a]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mm-workspace max-w-6xl">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Newspaper aria-hidden="true" className="size-6 text-[var(--primary)]" /> News
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-stone-600">Browse attributed headlines, save articles, and build private briefings with links to the original reporting.</p>
            {supportsNews && <a href="#briefing-history-title" className="mt-3 inline-block text-sm font-semibold text-[var(--primary-hover)] underline lg:hidden">Jump to briefing history</a>}
          </div>
          {supportsNews ? (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <NewsFeed onBriefingCreated={(briefing) => {
                setSelection(briefing);
                setHistoryVersion((version) => version + 1);
              }} />
              <NewsHistory key={historyVersion} selection={selection} onSelection={setSelection} />
            </div>
          ) : (
            <p className="mm-surface p-5 text-sm text-stone-600">News requires the FastAPI runtime.</p>
          )}
        </main>
      </div>
    </div>
  );
}
