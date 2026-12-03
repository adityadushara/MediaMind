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
import { Plus } from "lucide-react";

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
        <div role="status" aria-label={`Loading ${label}`} className="animate-pulse rounded-xl border border-stone-200 bg-white p-4">
          <div className="h-3 w-24 rounded bg-stone-200" />
          <div className="mt-3 h-6 w-2/3 rounded bg-stone-100" />
          <div className="mt-2 h-3 w-1/3 rounded bg-stone-100" />
          <span className="sr-only">Loading {label}…</span>
        </div>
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

  const query = searchQuery.trim();
  const normalizedQuery = query.toLowerCase();

  return (
    <div className="min-h-screen bg-[#f6f7fb] text-[#181b31] flex">
      <a href="#dashboard-overview" className="sr-only focus:not-sr-only focus:fixed focus:z-40 focus:m-3 focus:rounded-md focus:bg-white focus:p-3 focus:outline-2 focus:outline-[#5344dc]">
        Skip to dashboard content
      </a>
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          onOpenAskAI={() => setIsAskAIOpen(true)}
          searchQuery={searchQuery}
          searchLabel="Filter recent items"
          onSearchChange={setSearchQuery}
          onSearchSubmit={() => router.push(query ? `/library?${new URLSearchParams({ search: query })}` : "/library")}
        />

        <main id="dashboard-overview" tabIndex={-1} className="flex-1 px-4 py-5 sm:p-6 xl:p-8 max-w-[86rem] w-full mx-auto space-y-5 min-w-0">
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3.5 sm:px-5">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#4939bd]">Personal media workspace</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em] sm:text-[1.7rem]">Dashboard</h1>
              <p className="mt-1 text-sm text-stone-600">Everything you saved, at a glance.</p>
            </div>
            <button
              type="button"
              onClick={() => setIsUploadOpen(true)}
              className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#5344dc] px-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#4435be] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
            >
              <Plus aria-hidden="true" className="size-4" />
              Add Screenshot
            </button>
          </section>

          <DashboardPanel label="processing status" state={jobs} onRetry={refreshJobs}>
            {(data) => <ProcessingStatusBanner jobs={data} onRetried={refreshData} />}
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
