"use client";

import React, { useEffect, useState, useCallback, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { MetricsCards } from "@/components/dashboard/MetricsCards";
import { ProcessingStatusBanner } from "@/components/dashboard/ProcessingStatusBanner";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import { QuickUploadModal } from "@/components/dashboard/QuickUploadModal";
import { AskLibraryModal } from "@/components/dashboard/AskLibraryModal";
import {
  getLibraryItems,
  getLibraryStats,
  getProcessingJobs,
} from "@/lib/api";
import { LibraryItem, LibraryStats, ProcessingJob } from "@/types";
import { BookOpen, Clapperboard, Image as ImageIcon, Plus, ScanLine } from "lucide-react";

type PanelState<T> = { data?: T; status: "loading" | "ready" | "error" };

function DashboardPanel<T>({ label, state, onRetry, children }: {
  label: string;
  state: PanelState<T>;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  return (
    <>
      {state.status === "loading" && state.data === undefined && (
        <p role="status" className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600">
          Loading {label}…
        </p>
      )}
      {state.status === "error" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-900">
          <p role="alert">
            Couldn’t load {label}.{state.data !== undefined && " Showing the last available data."}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 rounded-md px-2 font-semibold hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-700"
          >
            Retry {label}
          </button>
        </div>
      )}
      {state.data !== undefined && children(state.data)}
    </>
  );
}

export function DashboardOverview() {
  const router = useRouter();
  const [libraryItems, setLibraryItems] = useState<PanelState<LibraryItem[]>>({ status: "loading" });
  const [stats, setStats] = useState<PanelState<LibraryStats>>({ status: "loading" });
  const [jobs, setJobs] = useState<PanelState<ProcessingJob[]>>({ status: "loading" });
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isAskAIOpen, setIsAskAIOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const refreshItems = useCallback(async () => {
    setLibraryItems((current) => ({ ...current, status: "loading" }));
    try {
      const result = await getLibraryItems({ limit: 10 }, { fresh: true });
      setLibraryItems({ status: "ready", data: result.items });
    } catch {
      setLibraryItems((current) => ({ ...current, status: "error" }));
    }
  }, []);

  const refreshStats = useCallback(async () => {
    setStats((current) => ({ ...current, status: "loading" }));
    try {
      const data = await getLibraryStats({ fresh: true });
      setStats({ status: "ready", data });
    } catch {
      setStats((current) => ({ ...current, status: "error" }));
    }
  }, []);

  const refreshJobs = useCallback(async () => {
    setJobs((current) => ({ ...current, status: "loading" }));
    try {
      const data = await getProcessingJobs(undefined, { fresh: true });
      setJobs({ status: "ready", data });
    } catch {
      setJobs((current) => ({ ...current, status: "error" }));
    }
  }, []);

  const refreshData = useCallback(async () => {
    await Promise.all([refreshItems(), refreshStats(), refreshJobs()]);
  }, [refreshItems, refreshStats, refreshJobs]);

  useEffect(() => {
    queueMicrotask(() => void refreshData());
  }, [refreshData]);

  const hasActiveJobs = jobs.data?.some(
    (job) => job.status === "queued" || job.status === "processing" || job.status === "awaiting_identification"
  );
  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = setInterval(() => void refreshData(), 8000);
    return () => clearInterval(timer);
  }, [hasActiveJobs, refreshData]);

  const pendingReviewCount = stats.data?.needs_review ?? 0;
  const query = searchQuery.trim();
  const normalizedQuery = query.toLowerCase();

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-[#181b31] flex">
      <a href="#dashboard-overview" className="sr-only focus:not-sr-only focus:fixed focus:z-40 focus:m-3 focus:rounded-md focus:bg-white focus:p-3 focus:outline-2 focus:outline-[#5344dc]">
        Skip to dashboard content
      </a>
      <Sidebar pendingReviewCount={pendingReviewCount} />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          onOpenAskAI={() => setIsAskAIOpen(true)}
          searchQuery={searchQuery}
          searchLabel="Filter recent items"
          onSearchChange={setSearchQuery}
          onSearchSubmit={() => router.push(query ? `/library?${new URLSearchParams({ search: query })}` : "/library")}
        />

        <main id="dashboard-overview" tabIndex={-1} className="flex-1 px-4 py-5 sm:p-7 xl:p-9 max-w-[86rem] w-full mx-auto space-y-7 min-w-0">
          <section className="relative isolate overflow-hidden rounded-2xl border border-[#ded9fa] bg-linear-to-br from-[#f6f4ff] via-[#eeecff] to-[#e4e0ff] px-5 py-7 sm:px-8 sm:py-9 lg:px-10">
            <div className="relative z-10 max-w-xl lg:max-w-[62%]">
              <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#4939bd]">
                <span className="size-1.5 rounded-full bg-[#5344dc]" aria-hidden="true" />
                Personal media workspace
              </p>
              <h1 className="mt-3 max-w-[15ch] text-[clamp(2rem,4.2vw,4rem)] leading-[1.01] font-semibold tracking-[-0.055em]">
                Good finds belong in your library.
              </h1>
              <p className="mt-4 max-w-[40ch] text-sm leading-relaxed text-[#55536b] sm:text-base">
                Turn screenshots of books, films, and videos into a collection you can come back to.
              </p>
              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                className="mt-6 inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#5344dc] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#4435be] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
              >
                <Plus aria-hidden="true" className="size-4" />
                Add Screenshot
              </button>
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 hidden w-[43%] overflow-hidden lg:block">
              <div className="absolute inset-0 bg-[radial-gradient(#a59ae6_1px,transparent_1px)] bg-size-[14px_14px] opacity-35 [mask-image:linear-gradient(to_right,transparent,black_40%)]" />
              <div className="absolute top-1/2 left-[55%] size-60 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#cfc7f8]" />
              <div className="absolute top-1/2 left-[55%] size-48 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#cfc7f8]" />
              <div className="absolute top-1/2 left-[55%] flex h-32 w-36 -translate-x-[75%] -translate-y-[42%] -rotate-16 items-end rounded-xl border border-[#cec6ff] bg-[#dcd6ff] p-3 text-[#6f5bd2] shadow-lg shadow-[#6050b7]/10">
                <BookOpen className="size-5" />
              </div>
              <div className="absolute top-1/2 left-[55%] flex h-32 w-36 -translate-x-[22%] -translate-y-[59%] rotate-16 items-start justify-end rounded-xl border border-[#dcd4ff] bg-[#f7f4ff] p-3 text-[#6f5bd2] shadow-lg shadow-[#6050b7]/10">
                <Clapperboard className="size-5" />
              </div>
              <div className="absolute top-1/2 left-[55%] flex h-28 w-32 -translate-x-1/2 -translate-y-1/2 rotate-[-5deg] items-center justify-center rounded-xl border border-[#6659e5] bg-[#5344dc] text-white shadow-xl shadow-[#6050b7]/25">
                <ScanLine className="absolute inset-0 m-auto size-16 text-[#a99cff]" strokeWidth={1} />
                <ImageIcon className="size-8" strokeWidth={1.4} />
              </div>
            </div>
          </section>

          <DashboardPanel label="processing status" state={jobs} onRetry={refreshJobs}>
            {(data) => <ProcessingStatusBanner jobs={data} pendingReviewCount={pendingReviewCount} onRetried={refreshData} />}
          </DashboardPanel>
          <DashboardPanel label="library totals" state={stats} onRetry={refreshStats}>
            {(data) => (
              <MetricsCards
                totalItems={data.total}
                wantToConsume={data.by_status.want_to_consume}
                consuming={data.by_status.consuming}
                completed={data.by_status.completed}
              />
            )}
          </DashboardPanel>
          <DashboardPanel label="recent activity" state={libraryItems} onRetry={refreshItems}>
            {(data) => (
              <RecentActivity
                items={normalizedQuery ? data.filter((item) =>
                  [item.title, item.creator, item.subcategory, item.genre].some(
                    (value) => value?.toLowerCase().includes(normalizedQuery)
                  )
                ) : data}
                searchTerm={query}
                onOpenUpload={() => setIsUploadOpen(true)}
              />
            )}
          </DashboardPanel>
        </main>
      </div>

      <QuickUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onUploadSuccess={refreshData}
      />

      <AskLibraryModal
        isOpen={isAskAIOpen}
        onClose={() => setIsAskAIOpen(false)}
      />
    </div>
  );
}
