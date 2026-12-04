"use client";

import React, { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import {
  getSourceAssets,
  getSourceAssetDetail,
  peekCachedList,
  retryProcessingJob,
  deleteSourceAsset,
} from "@/lib/api";
import { CustomSelect, SelectOption } from "@/components/ui/CustomSelect";
import { ImageViewerModal } from "@/components/ui/ImageViewerModal";
import { AuthedImage } from "@/components/ui/AuthedImage";
import { ConfirmModal, ModalShell } from "@/components/ui/ConfirmModal";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { OriginalDownload } from "@/components/library/OriginalDownload";
import { canPreviewSource } from "@/lib/sourceMedia";
import { useAuth } from "@/context/AuthContext";
import {
  SourceAsset,
  SourceAssetDetail,
  JobStatus,
} from "@/types";
import {
  Image as ImageIcon,
  FileText,
  RefreshCw,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RotateCcw,
  ExternalLink,
  X,
  Plus,
  ArrowRight,
  SlidersHorizontal,
  BookOpen,
  ZoomIn,
  Trash2,
} from "lucide-react";

const SOURCES_STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "queued", label: "Queued" },
  { value: "processing", label: "Processing" },
  { value: "awaiting_identification", label: "Ready for AI" },
  { value: "identified", label: "Identified" },
  { value: "needs_review", label: "Needs Review" },
  { value: "unidentified", label: "Unidentified" },
  { value: "failed", label: "Failed" },
];

const SOURCES_SORT_OPTIONS: SelectOption[] = [
  { value: "newest", label: "Newest First" },
  { value: "oldest", label: "Oldest First" },
];

export default function SourcesPage() {
  const { user, isLoading: isAuthLoading } = useAuth();
  const [assets, setAssets] = useState<SourceAsset[]>(() => {
    const cached = peekCachedList<{ items?: SourceAsset[] }>("/api/v1/assets");
    return Array.isArray(cached?.items) ? cached.items : [];
  });
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(
    () => peekCachedList<{ items?: SourceAsset[] }>("/api/v1/assets") === null
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const fetchSequence = useRef(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [viewerImage, setViewerImage] = useState<{ url: string; title: string } | null>(null);
  const [page, setPage] = useState(0);
  const limit = 16;

  // Detail Drawer state
  const [selectedAsset, setSelectedAsset] = useState<SourceAssetDetail | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; fileName: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const promptDeleteAsset = (assetId: string, fileName: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDeleteTarget({ id: assetId, fileName });
  };

  const handleConfirmDeleteAsset = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setIsDeleting(true);

    // Remove the row the moment the person confirms. Waiting for the request
    // before updating the list made every delete look like a page reload.
    setDeleteTarget(null);
    setAssets((prev) => prev.filter((asset) => asset.id !== target.id));
    setTotalCount((prev) => Math.max(0, prev - 1));
    if (selectedAsset?.id === target.id) {
      setSelectedAsset(null);
    }

    try {
      await deleteSourceAsset(target.id);
      showToast(`'${target.fileName}' was permanently deleted.`);
      await loadSources({ silent: true });
    } catch (err) {
      showToast(
        "Failed to delete source: " + (err instanceof Error ? err.message : String(err)),
        "error"
      );
      // Put the list back in sync with the server after a failed delete.
      await loadSources({ silent: true });
    } finally {
      setIsDeleting(false);
    }
  };

  const loadSources = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!user) return;
      const sequence = ++fetchSequence.current;
      if (!options?.silent) setIsLoading(true);
      try {
        const res = await getSourceAssets({
          search: searchQuery.trim() || undefined,
          status: statusFilter === "all" ? undefined : statusFilter,
          sort: sortOrder,
          limit,
          offset: page * limit,
        });
        const rawItems = res?.items || [];
        if (sequence !== fetchSequence.current) return;
        setAssets(Array.isArray(rawItems) ? rawItems : []);
        setTotalCount(res?.total || 0);
        setLoadFailed(false);
      } catch {
        if (sequence === fetchSequence.current && !options?.silent) setLoadFailed(true);
      } finally {
        if (sequence === fetchSequence.current) setIsLoading(false);
      }
    },
    [user, searchQuery, statusFilter, sortOrder, page]
  );

  // A single fetch path: the previous duplicate effect fired two overlapping
  // requests for every filter change.
  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      fetchSequence.current++;
      queueMicrotask(() => {
        setAssets([]);
        setTotalCount(0);
        setSelectedAsset(null);
        setIsLoading(false);
      });
      return;
    }
    loadSources();
  }, [loadSources, user, isAuthLoading]);

  const hasActiveJobs =
    assets.some((a) => a.latest_status === "queued" || a.latest_status === "processing") ||
    selectedAsset?.latest_job?.status === "queued" ||
    selectedAsset?.latest_job?.status === "processing";

  useEffect(() => {
    if (isAuthLoading || !user || !hasActiveJobs) return;
    const selectedId = selectedAsset?.id;
    const timer = setInterval(async () => {
      await loadSources({ silent: true });
      if (selectedId) {
        try {
          const detail = await getSourceAssetDetail(selectedId);
          setSelectedAsset(detail);
        } catch {
          // keep existing
        }
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveJobs, loadSources, selectedAsset?.id, user, isAuthLoading]);

  const handleOpenDetail = async (assetId: string) => {
    try {
      const detail = await getSourceAssetDetail(assetId);
      setSelectedAsset(detail);
    } catch (e) {
      console.error("Failed to load asset detail", e);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    setRetryingJobId(jobId);
    try {
      const updated = await retryProcessingJob(jobId);
      if (selectedAsset && selectedAsset.latest_job?.id === jobId) {
        setSelectedAsset({ ...selectedAsset, latest_job: updated, latest_status: updated.status as JobStatus });
      }
      setAssets((prev) =>
        prev.map((a) => (a.id === selectedAsset?.id ? { ...a, latest_status: updated.status as JobStatus } : a))
      );
      showToast("Job retry initiated successfully.");
    } catch (err) {
      showToast("Failed to retry job: " + (err instanceof Error ? err.message : String(err)), "error");
    } finally {
      setRetryingJobId(null);
    }
  };

  const getStatusBadge = (status?: string | null) => {
    switch (status) {
      case "identified":
      case "completed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-300">
            <CheckCircle2 className="h-3 w-3" />
            <span>{status === "completed" ? "Completed" : "Identified"}</span>
          </span>
        );
      case "needs_review":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
            <AlertCircle className="h-3 w-3" />
            <span>Needs Review</span>
          </span>
        );
      case "awaiting_identification":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-300">
            <Clock className="h-3 w-3" />
            <span>Ready for AI</span>
          </span>
        );
      case "failed":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-300">
            <AlertCircle className="h-3 w-3" />
            <span>Failed</span>
          </span>
        );
      case "queued":
      case "processing":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-300">
            <Clock className="h-3 w-3" />
            <span>{status === "processing" ? "Processing" : "Queued"}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-600 border border-stone-300">
            <span>{status || "Stored"}</span>
          </span>
        );
    }
  };

  const totalPages = Math.ceil(totalCount / limit);

  return (
    <AuthGuard featureName="Saved Sources">
      <div className="flex min-h-screen bg-stone-50 text-stone-900">
      <Sidebar />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          searchLabel="Search originals"
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            setPage(0);
          }}
        />

        <main className="mm-workspace">
          {/* Toast Notification */}
          {toast && (
            <div role={toast.type === "error" ? "alert" : "status"}
              className={`p-4 rounded-2xl border flex items-center justify-between text-sm transition-all duration-300 shadow-md ${
                toast.type === "success"
                  ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                  : "bg-rose-50 border-rose-300 text-rose-900"
              }`}
            >
              <div className="flex items-center gap-3">
                {toast.type === "success" ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-600" />
                )}
                <span className="font-semibold">{toast.message}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setToast(null)}
                className="text-stone-400 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <section className="mm-surface" aria-labelledby="sources-heading">
            <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
              <div className="min-w-0">
                <h1 id="sources-heading" className="text-[1.35rem] font-semibold tracking-[-0.025em] sm:text-[1.5rem]">
                  Saved Sources
                </h1>
                <p className="mm-caption mt-0.5">
                  {totalCount > 0
                    ? `${totalCount} ${totalCount === 1 ? "original" : "originals"} kept exactly as uploaded`
                    : "The originals behind your library entries, always kept as uploaded."}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadSources()}
                  disabled={isLoading}
                  className="mm-secondary min-h-9 px-2.5 text-xs"
                  title="Reload sources"
                >
                  <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin" : ""}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <Link href="/capture" className="mm-primary min-h-9 px-3 text-xs">
                  <Plus className="size-3.5" /> Add source
                </Link>
              </div>
            </div>
          </section>

          {/* Filters & Search Toolbar */}
          <div className="mm-surface flex flex-col items-start justify-between gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
            <p className="flex min-w-0 items-center gap-2 text-[12.5px] text-stone-500">
              <SlidersHorizontal size={14} className="shrink-0 text-stone-400" aria-hidden="true" />
              <span className="wrap-anywhere">
                {searchQuery.trim()
                  ? `Filtering by name: “${searchQuery.trim()}”`
                  : `${totalCount} ${totalCount === 1 ? "source" : "sources"}`}
              </span>
            </p>

            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="flex items-center gap-1.5">
                <span className="sr-only sm:not-sr-only sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-[0.08em] sm:text-stone-400">Status</span>
                <CustomSelect
                  value={statusFilter}
                  onChange={(val) => {
                    setStatusFilter(val);
                    setPage(0);
                  }}
                  options={SOURCES_STATUS_OPTIONS}
                  size="sm"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="sr-only sm:not-sr-only sm:text-[11px] sm:font-semibold sm:uppercase sm:tracking-[0.08em] sm:text-stone-400">Sort</span>
                <CustomSelect
                  value={sortOrder}
                  onChange={(val) => {
                    setSortOrder(val as "newest" | "oldest");
                    setPage(0);
                  }}
                  options={SOURCES_SORT_OPTIONS}
                  size="sm"
                />
              </div>
            </div>
          </div>

          {/* Sources Grid */}
          {isLoading ? (
            <div role="status" className="mm-empty text-sm text-stone-600">
              <RefreshCw className="size-5 animate-spin text-amber-600" /> Loading saved sources...
            </div>
          ) : loadFailed ? (
            <div role="alert" className="mm-empty">
              <h2 className="text-xl font-semibold tracking-tight">Couldn’t load sources</h2>
              <p className="text-sm text-stone-600">Your originals haven’t changed. Try refreshing the vault.</p>
              <button type="button" className="mm-secondary" onClick={() => loadSources()}>Try again</button>
            </div>
          ) : !assets || assets.length === 0 ? (
            <div className="mm-empty">
              <span className="grid size-12 place-items-center rounded-2xl bg-[var(--primary-soft)] text-[var(--primary)]"><ImageIcon size={22} /></span>
              <h2 className="text-xl font-semibold tracking-tight text-stone-900">No sources found</h2>
              {searchQuery || statusFilter !== "all" ? (
                <button type="button" className="mm-secondary" onClick={() => { setSearchQuery(""); setStatusFilter("all"); setPage(0); }}>Reset filters</button>
              ) : (
                <p className="max-w-sm text-sm text-stone-600">Captured originals stay here whenever you need to inspect or download them.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-4">
              {assets.map((asset) => (
                <article
                  key={asset.id}
                  className="group relative flex min-w-0 flex-col overflow-hidden rounded-[1.1rem] border border-stone-200 bg-white p-2.5 shadow-[var(--shadow-xs)] transition-all duration-200 hover:-translate-y-0.5 hover:border-stone-300 hover:shadow-[var(--shadow-md)]"
                >
                  <button type="button" aria-label={`Inspect ${asset.item_title || asset.file_name}`} className="block min-w-0 space-y-3 rounded-xl text-left after:absolute after:inset-0 after:rounded-2xl after:content-['']" onClick={() => handleOpenDetail(asset.id)}>
                    {/* Thumbnail preview */}
                    <div className="relative flex aspect-[4/5] items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-50">
                      {asset.signed_url && canPreviewSource(asset.mime_type) ? (
                        <AuthedImage
                          src={asset.signed_url}
                          alt=""
                          className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                        />
                      ) : (
                        <FileText className="h-6 w-6 text-stone-400" aria-hidden="true" />
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] font-mono text-stone-500 truncate">
                          {asset.image_width && asset.image_height
                            ? `${asset.image_width}×${asset.image_height}`
                            : "Original"}
                        </span>
                        {getStatusBadge(asset.latest_status)}
                      </div>
                      <p className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-stone-900 transition-colors group-hover:text-[var(--primary-hover)]">
                        {asset.item_title || asset.file_name}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-stone-500">
                        {asset.item_title ? asset.file_name : "Not linked to an item"}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-stone-400">
                        {(asset.file_size_bytes / (1024 * 1024)).toFixed(2)} MB · {new Date(asset.created_at).toLocaleDateString()}
                      </p>
                    </div>
                  </button>

                  <div className="mt-1 flex items-center justify-between border-t border-stone-100 px-0.5 pt-1.5 text-[11px]">
                    <span className="truncate font-mono text-[10px] text-stone-300" title={asset.sha256_hash}>
                      {asset.sha256_hash.substring(0, 8)}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => promptDeleteAsset(asset.id, asset.file_name, e)}
                        disabled={isDeleting}
                        className="relative z-10 rounded-lg p-1 text-stone-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        title="Delete original"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <span aria-hidden="true" className="inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-semibold text-[var(--primary)]">
                        Inspect <ArrowRight size={13} aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t border-stone-200 text-xs">
              <span className="text-stone-500 font-medium">
                Showing {page * limit + 1} to {Math.min((page + 1) * limit, totalCount)} of {totalCount} sources
              </span>
              <div className="flex items-center gap-2">
                <button
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-300 text-stone-700 font-bold shadow-sm disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="font-mono text-stone-600 font-bold">
                  {page + 1} / {totalPages}
                </span>
                <button
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-stone-300 text-stone-700 font-bold shadow-sm disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Source Screenshot Details & Inspection Drawer */}
      {selectedAsset && (
        <ModalShell onClose={() => setSelectedAsset(null)} labelledBy="source-detail-title" className="mm-panel mm-drawer flex flex-col justify-between gap-6 p-5 sm:p-7">
            <div>
              {/* Header */}
              <div className="flex items-start justify-between pb-3 border-b border-stone-200">
                <div>
                  <span className="mm-eyebrow">Original source</span>
                  <h3 id="source-detail-title" className="break-all text-xl font-semibold tracking-tight text-stone-900">
                    {selectedAsset.item_title || selectedAsset.file_name}
                  </h3>
                  <p className="text-xs font-mono text-stone-500">ID: {selectedAsset.id}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close source details" data-initial-focus
                  onClick={() => setSelectedAsset(null)}
                  className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* High-res Image Preview with signed URL */}
              {canPreviewSource(selectedAsset.mime_type) ? <button
                type="button"
                disabled={!selectedAsset.signed_url}
                onClick={() =>
                  selectedAsset.signed_url &&
                  setViewerImage({ url: selectedAsset.signed_url, title: selectedAsset.file_name })
                }
                className="group/zoom relative my-4 flex max-h-[420px] min-h-[200px] w-full items-center justify-center overflow-hidden rounded-xl border border-stone-200 bg-stone-100 disabled:cursor-default"
                title="Click to inspect full resolution screenshot"
              >
                {selectedAsset.signed_url ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={selectedAsset.signed_url}
                      alt={selectedAsset.file_name}
                      className="w-full h-auto max-h-[420px] object-contain group-hover/zoom:scale-[1.01] transition-transform"
                    />
                    <div className="absolute inset-0 bg-stone-900/0 group-hover/zoom:bg-stone-900/10 transition-colors flex items-center justify-center">
                      <span className="opacity-0 group-hover/zoom:opacity-100 transition-opacity px-3 py-1.5 rounded-xl bg-stone-900/80 text-white text-xs font-semibold backdrop-blur-xs flex items-center gap-1.5">
                        <ZoomIn className="h-3.5 w-3.5" />
                        <span>Click to Zoom & Inspect</span>
                      </span>
                    </div>
                  </>
                ) : (
                  <ImageIcon className="h-8 w-8 text-stone-400" />
                )}
              </button> : (
                <div className="my-4">
                  <OriginalDownload id={selectedAsset.id} filename={selectedAsset.file_name} />
                </div>
              )}

              {/* Metadata specs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-stone-50 border border-stone-200 text-xs">
                <div>
                  <span className="text-stone-500 block text-[10px] uppercase font-mono font-semibold">Dimensions</span>
                  <span className="font-mono text-stone-800 font-semibold">
                    {selectedAsset.image_width && selectedAsset.image_height
                      ? `${selectedAsset.image_width} × ${selectedAsset.image_height} px`
                      : "Unknown"}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block text-[10px] uppercase font-mono font-semibold">File Size</span>
                  <span className="font-mono text-stone-800 font-semibold">
                    {(selectedAsset.file_size_bytes / (1024 * 1024)).toFixed(2)} MB ({selectedAsset.mime_type})
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block text-[10px] uppercase font-mono font-semibold">Uploaded Date</span>
                  <span className="font-mono text-stone-800 font-semibold">
                    {new Date(selectedAsset.created_at).toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block text-[10px] uppercase font-mono font-semibold">Processing State</span>
                  <div className="mt-0.5">{getStatusBadge(selectedAsset.latest_status)}</div>
                </div>
                <div className="col-span-2">
                  <span className="text-stone-500 block text-[10px] uppercase font-mono font-semibold">SHA-256 Fingerprint</span>
                  <span className="font-mono text-[11px] text-stone-600 break-all">
                    {selectedAsset.sha256_hash}
                  </span>
                </div>
              </div>

              {/* Latest Job & Retry Actions */}
              {selectedAsset.latest_job && (
                <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-800">Ingestion Job</span>
                    <span className="font-mono text-stone-500 text-[10px]">
                      Attempts: {selectedAsset.latest_job.retry_count} / {selectedAsset.latest_job.max_retries}
                    </span>
                  </div>
                  {selectedAsset.latest_job.error_message && (
                    <p className="text-xs text-rose-600 font-mono">
                      Error: {selectedAsset.latest_job.error_message}
                    </p>
                  )}
                  {selectedAsset.latest_job.status === "failed" &&
                    selectedAsset.latest_job.retry_count >= selectedAsset.latest_job.max_retries && (
                    <p className="text-xs text-stone-600">
                      Retry limit reached. Your original is still saved; you can correct its entry in My Library.
                    </p>
                  )}
                  {["failed", "unidentified", "awaiting_identification"].includes(selectedAsset.latest_job.status) &&
                    selectedAsset.latest_job.retry_count < selectedAsset.latest_job.max_retries && (
                    <div className="pt-2 flex justify-end">
                      <button
                        disabled={retryingJobId === selectedAsset.latest_job.id}
                        onClick={() => handleRetryJob(selectedAsset.latest_job!.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-stone-300 hover:bg-stone-100 text-xs font-bold text-stone-800 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className={`h-3 w-3 ${retryingJobId === selectedAsset.latest_job.id ? "animate-spin" : ""}`} />
                        <span>Re-enqueue Job</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Associated Media Library Items */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase font-mono text-stone-500 flex items-center gap-1.5">
                  <BookOpen className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Associated Media Items ({(selectedAsset.library_items || []).length})</span>
                </h4>
                {(selectedAsset.library_items || []).length === 0 ? (
                  <p className="text-xs text-stone-500 italic p-3 bg-stone-50 rounded-lg border border-stone-200">
                    Not linked to a library item. The original is still saved.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(selectedAsset.library_items || []).map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-stone-50 border border-stone-200 text-xs hover:border-amber-400 transition-colors"
                      >
                        <div>
                          <p className="font-bold text-stone-900">{it.title}</p>
                          <p className="text-[11px] text-stone-600 capitalize">
                            {it.creator ? `${it.creator} • ` : ""}{it.content_type.replace("_", " ")}
                          </p>
                        </div>
                        <a
                          href={`/library`}
                          className="p-1 rounded text-stone-400 hover:text-amber-700 transition-colors"
                          title="View in Library"
                        >
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-stone-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => promptDeleteAsset(selectedAsset.id, selectedAsset.file_name)}
                disabled={isDeleting}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-bold transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete Original</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedAsset(null)}
                className="px-5 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold transition-colors cursor-pointer"
              >
                Close Vault Inspector
              </button>
            </div>
        </ModalShell>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      <ImageViewerModal
        isOpen={!!viewerImage}
        onClose={() => setViewerImage(null)}
        imageUrl={viewerImage?.url}
        title={viewerImage?.title}
      />

      {/* Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDeleteAsset}
        title="Permanently delete original?"
        description={
          <div className="space-y-2">
            <p>
              Are you sure you want to permanently delete{" "}
              <span className="font-semibold text-stone-900">
                &lsquo;{deleteTarget?.fileName}&rsquo;
              </span>
              ?
            </p>
            <p className="text-[11px] text-stone-500">
              This removes the original file and any associated processing evidence. Linked library items stay in your library. This action cannot be undone.
            </p>
          </div>
        }
        confirmText="Permanently Delete"
        variant="danger"
        icon="trash"
        isLoading={isDeleting}
      />
    </div>
    </AuthGuard>
  );
}
