"use client";

import React, { Suspense, useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { AskLibraryModal } from "@/components/dashboard/AskLibraryModal";
import { QuickUploadModal } from "@/components/dashboard/QuickUploadModal";
import { describeDirectLink } from "@/lib/links";
import {
  getLibraryItems,
  getLibraryItemDetail,
  updateLibraryItem,
  deleteLibraryItem,
  createLibraryItem,
  getSourceAssets,
  linkSourceToLibraryItem,
  unlinkSourceFromLibraryItem,
  getSubcategories,
  resolveMediaUrl,
  verifyLibraryItem,
} from "@/lib/api";
import { CustomSelect, SelectOption } from "@/components/ui/CustomSelect";
import { ImageViewerModal } from "@/components/ui/ImageViewerModal";
import { ConfirmModal, ModalShell } from "@/components/ui/ConfirmModal";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { OriginalDownload } from "@/components/library/OriginalDownload";
import { canPreviewSource } from "@/lib/sourceMedia";
import { useAuth } from "@/context/AuthContext";
import {
  LibraryItem,
  LibraryItemDetail,
  LibraryItemListResponse,
  ContentType,
  ConsumptionStatus,
  SourceAsset,
} from "@/types";
import {
  BookOpen,
  Film,
  Tv,
  Video,
  Podcast,
  GraduationCap,
  Newspaper,
  Mail,
  Folder,
  LayoutGrid,
  List,
  Star,
  Image as ImageIcon,
  ExternalLink,
  Trash2,
  X,
  Plus,
  CheckCircle2,
  Clock,
  Bookmark,
  PauseCircle,
  XCircle,
  Unlink,
  Tag,
  ArrowUpDown,
  ZoomIn,
  Check,
  Edit3,
  Sparkles,
  Filter,
  SlidersHorizontal,
  ArrowRight,
  Loader2,
} from "lucide-react";

const LIBRARY_PAGE_SIZE = 20;

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Statuses" },
  { value: "want_to_consume", label: "Want to Study/Watch", icon: <Bookmark className="h-3.5 w-3.5 text-orange-600" /> },
  { value: "consuming", label: "Reading/Watching", icon: <Clock className="h-3.5 w-3.5 text-blue-600" /> },
  { value: "completed", label: "Completed", icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> },
  { value: "on_hold", label: "On Hold", icon: <PauseCircle className="h-3.5 w-3.5 text-amber-600" /> },
  { value: "dropped", label: "Dropped", icon: <XCircle className="h-3.5 w-3.5 text-stone-400" /> },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "created_at", label: "Date Added" },
  { value: "title", label: "Title" },
  { value: "user_rating", label: "My Rating" },
];

// Human verification states, kept separate from AI confidence. "Needs Review"
// is where uncertain AI matches live until the user confirms them.
const VERIFICATION_FILTER_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Entries" },
  { value: "needs_review", label: "Needs Review", icon: <Sparkles className="h-3.5 w-3.5 text-amber-600" /> },
  { value: "unverified", label: "Unverified" },
  { value: "auto_accepted", label: "AI Accepted", icon: <Check className="h-3.5 w-3.5 text-blue-600" /> },
  { value: "verified", label: "Verified", icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> },
  { value: "manual_entry", label: "Manual Entry", icon: <Edit3 className="h-3.5 w-3.5 text-stone-500" /> },
];

const CARD_STATUS_OPTIONS: SelectOption[] = [
  { value: "want_to_consume", label: "Want to Study/Watch" },
  { value: "consuming", label: "Reading/Watching" },
  { value: "completed", label: "Completed" },
  { value: "on_hold", label: "On Hold" },
  { value: "dropped", label: "Dropped" },
];

const CONTENT_TYPE_SELECT_OPTIONS: SelectOption[] = [
  { value: "book", label: "📚 Book" },
  { value: "youtube_video", label: "▶️ YouTube Video" },
  { value: "movie", label: "🎬 Movie" },
  { value: "tv_show", label: "📺 TV Show" },
  { value: "course", label: "🎓 Course" },
  { value: "podcast", label: "🎙️ Podcast" },
  { value: "article", label: "📰 Substack & Article" },
  { value: "newsletter", label: "✉️ Newsletter" },
  { value: "other", label: "📁 Other" },
];

function MediaItemThumbnail({
  item,
  onInspect,
  viewMode = "grid",
  badge,
}: {
  item: LibraryItem;
  onInspect: () => void;
  viewMode?: "grid" | "list";
  badge: { icon: React.ReactNode; label: string; bg: string };
}) {
  const primaryUrl = item.cover_image_url || item.screenshot_url || "";
  const fallbackUrl =
    item.screenshot_url && item.screenshot_url !== item.cover_image_url
      ? item.screenshot_url
      : "";

  const [src, setSrc] = useState<string>(resolveMediaUrl(primaryUrl));
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(!primaryUrl);
  const [syncedPrimary, setSyncedPrimary] = useState(primaryUrl);

  // Reset derived image state when the item's media changes. Adjusting state
  // during render is the recommended alternative to a cascading effect.
  if (syncedPrimary !== primaryUrl) {
    setSyncedPrimary(primaryUrl);
    setSrc(resolveMediaUrl(primaryUrl));
    setTriedFallback(false);
    setFailed(!primaryUrl);
  }

  const handleError = () => {
    if (!triedFallback && fallbackUrl) {
      setTriedFallback(true);
      setSrc(resolveMediaUrl(fallbackUrl));
    } else {
      setFailed(true);
    }
  };

  // An item with no preserved screenshot has nothing to inspect; offering
  // "Zoom Image" there opened an empty viewer.
  const hasImage = !failed && Boolean(src);
  const Surface = hasImage ? "button" : "div";

  if (viewMode === "list") {
    return (
      <Surface
        type={hasImage ? "button" : undefined}
        onClick={hasImage ? onInspect : undefined}
        className={`h-16 w-16 rounded-xl overflow-hidden border border-stone-200 bg-stone-100 shrink-0 relative flex items-center justify-center shadow-2xs ${
          hasImage ? "cursor-pointer group/listthumb" : ""
        }`}
        title={hasImage ? "Click to view full screenshot" : undefined}
      >
        {hasImage ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={src}
            alt={item.title}
            referrerPolicy="no-referrer"
            onError={handleError}
            className="w-full h-full object-cover group-hover/listthumb:scale-105 transition-transform duration-300"
          />
        ) : (
          <span className="p-2 items-center justify-center text-stone-400">
            {badge.icon}
          </span>
        )}
      </Surface>
    );
  }

  return (
    <Surface
      type={hasImage ? "button" : undefined}
      onClick={hasImage ? onInspect : undefined}
      className={`relative mb-4 flex h-44 w-full items-center justify-center overflow-hidden rounded-xl border border-amber-100 bg-linear-to-br from-stone-100 to-amber-100 ${
        hasImage ? "cursor-pointer group/thumb" : ""
      }`}
      title={hasImage ? "Click to view full screenshot & inspect" : undefined}
    >
      {hasImage ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={src}
          alt={item.title}
          referrerPolicy="no-referrer"
          onError={handleError}
          className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-300"
        />
      ) : null}

      <span
        className={`${
          hasImage ? "hidden" : "flex"
        } flex-col items-center justify-center gap-1.5 text-stone-400 p-4 text-center`}
      >
        <span className={`p-3 rounded-2xl border ${badge.bg}`}>
          {badge.icon}
        </span>
        <span className="text-[11px] font-semibold text-stone-500">
          {badge.label}
        </span>
      </span>

      {hasImage && (
        <span className="absolute inset-0 flex items-center justify-center bg-stone-900/0 transition-colors group-hover/thumb:bg-stone-900/20 group-focus-visible/thumb:bg-stone-900/20">
          <span className="flex items-center gap-1.5 rounded-lg bg-stone-900/85 px-3 py-1.5 text-xs font-semibold text-white opacity-0 shadow-md backdrop-blur-xs transition-opacity group-hover/thumb:opacity-100 group-focus-visible/thumb:opacity-100">
            <ZoomIn className="h-3.5 w-3.5" />
            <span>Zoom Image</span>
          </span>
        </span>
      )}
    </Surface>
  );
}

function isProcessing(item: LibraryItem): boolean {
  return item.processing_status === "queued" ||
    item.processing_status === "awaiting_identification" ||
    item.processing_status === "processing";
}

function ProcessingBadge({ item }: { item: LibraryItem }) {
  if (item.verification_status !== "unverified" && item.verification_status !== "needs_review") return null;
  const active = isProcessing(item);
  const label = active ? "Analyzing" : item.processing_status === "failed" ? "Processing failed" :
    item.processing_status === "unidentified" ? "Unidentified" : null;
  if (!label) return null;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${item.processing_status === "failed" ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-stone-100 text-stone-600 border-stone-300"}`}>
      {active && <Loader2 className="h-3 w-3 animate-spin" />}
      {label}
    </span>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<main role="status" className="p-6 text-sm text-stone-600">Opening your library…</main>}>
      <LibraryRoute />
    </Suspense>
  );
}

function LibraryRoute() {
  const query = useSearchParams().toString();
  const { user } = useAuth();
  return <LibraryWorkspace key={JSON.stringify([user?.id, query])} query={query} />;
}

function LibraryWorkspace({ query }: { query: string }) {
  const { user, isLoading: isAuthLoading } = useAuth();
  const urlParams = new URLSearchParams(query);
  const userId = user?.id;
  const [page, setPage] = useState(1);
  const [listRevision, setListRevision] = useState(0);
  const [listResult, setListResult] = useState<{
    key: string;
    filterKey: string;
    data: LibraryItemListResponse | null;
  } | null>(null);
  const [isUploadOpen, setIsUploadOpen] = useState(() => urlParams.get("upload") === "true");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedType, setSelectedType] = useState<string>("all");
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>("all");
  const [subcategories, setSubcategories] = useState<string[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [selectedVerification, setSelectedVerification] = useState(() => urlParams.get("verification_status") || "all");
  const [archived, setArchived] = useState(() => urlParams.get("archived") === "true");
  const [favorites, setFavorites] = useState(() => urlParams.get("favorite") === "true");
  const [tag, setTag] = useState(() => urlParams.get("tag") || "");
  const [collection, setCollection] = useState(() => urlParams.get("collection") || "");
  const [searchQuery, setSearchQuery] = useState(() => urlParams.get("search") || "");
  const [sortBy, setSortBy] = useState<string>("created_at");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [isAskAIOpen, setIsAskAIOpen] = useState(false);
  const [viewerImage, setViewerImage] = useState<{
    url: string;
    fallbackUrl?: string;
    title: string;
  } | null>(null);

  // Detail Drawer state
  const [selectedItemDetail, setSelectedItemDetail] = useState<LibraryItemDetail | null>(null);
  const [itemToolFailed, setItemToolFailed] = useState(false);
  const editId = urlParams.get("edit");
  const inspectId = urlParams.get("inspect");
  const [isLinkingOpen, setIsLinkingOpen] = useState(false);
  const [availableSources, setAvailableSources] = useState<SourceAsset[]>([]);
  const [selectedSourceToLink, setSelectedSourceToLink] = useState<string>("");
  const [isLinkingLoading, setIsLinkingLoading] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);

  // Manual Add Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCreator, setNewCreator] = useState("");
  const [newType, setNewType] = useState<ContentType>("book");
  const [newSubcategory, setNewSubcategory] = useState("");
  const [newDirectUrl, setNewDirectUrl] = useState("");
  const [newStatus, setNewStatus] = useState<ConsumptionStatus>("want_to_consume");
  const [newOverview, setNewOverview] = useState("");

  // Edit Item Modal state
  const [editingItem, setEditingItem] = useState<LibraryItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editCreator, setEditCreator] = useState("");
  const [editType, setEditType] = useState<ContentType>("book");
  const [editSubcategory, setEditSubcategory] = useState("");
  const [editDirectUrl, setEditDirectUrl] = useState("");
  const [editStatus, setEditStatus] = useState<ConsumptionStatus>("want_to_consume");
  const [editOverview, setEditOverview] = useState("");
  const [editRating, setEditRating] = useState<number>(0);
  const [isUpdating, setIsUpdating] = useState(false);

  const searchTerm = searchQuery.trim();
  const offset = (page - 1) * LIBRARY_PAGE_SIZE;
  const filterKey = JSON.stringify([
    userId, selectedType, selectedSubcategory, selectedStatus, selectedVerification,
    searchTerm, sortBy, sortOrder, archived, favorites, tag, collection,
  ]);
  const requestKey = JSON.stringify([filterKey, offset, listRevision]);
  const isLoading = listResult?.key !== requestKey;
  const loadFailed = !isLoading && listResult.data === null;
  const items = (!isLoading && listResult.data?.items) || [];
  const total = listResult?.filterKey === filterKey ? listResult.data?.total ?? 0 : 0;
  const pageCount = Math.max(1, Math.ceil(total / LIBRARY_PAGE_SIZE));

  const reloadItems = useCallback(() => setListRevision((revision) => revision + 1), []);
  const refreshItems = useCallback((signal: AbortSignal, silent = false) => {
    if (!userId || isAuthLoading) return;
    void getLibraryItems({
      content_type: selectedType !== "all" ? selectedType : undefined,
      subcategory: selectedSubcategory !== "all" ? selectedSubcategory : undefined,
      consumption_status: selectedStatus !== "all" ? selectedStatus : undefined,
      verification_status: selectedVerification !== "all" ? selectedVerification : undefined,
      search: searchTerm || undefined,
      sort_by: sortBy,
      sort_order: sortOrder,
      limit: LIBRARY_PAGE_SIZE,
      offset,
      ...(archived ? { archived: true } : {}),
      ...(favorites ? { favorite: true } : {}),
      ...(tag.trim() ? { tag: tag.trim() } : {}),
      ...(collection.trim() ? { collection: collection.trim() } : {}),
    }, { fresh: true }).then((res) => {
      if (signal.aborted) return;
      const lastPage = Math.max(1, Math.ceil(res.total / LIBRARY_PAGE_SIZE));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setListResult({ key: requestKey, filterKey, data: res });
    }).catch(() => {
      if (!silent && !signal.aborted) {
        setListResult({ key: requestKey, filterKey, data: null });
      }
    });
  }, [
    userId,
    isAuthLoading,
    selectedType,
    selectedSubcategory,
    selectedStatus,
    selectedVerification,
    searchTerm,
    sortBy,
    sortOrder,
    offset,
    page,
    requestKey,
    filterKey,
    archived,
    favorites,
    tag,
    collection,
  ]);

  // Fetch subcategories when content type changes
  useEffect(() => {
    if (isAuthLoading) return;
    if (!user) {
      queueMicrotask(() => setSubcategories([]));
      return;
    }
    let isSubscribed = true;
    const typeParam = selectedType !== "all" ? selectedType : undefined;
    getSubcategories(typeParam).then((subs) => {
      if (isSubscribed) {
        setSubcategories(subs);
      }
    }).catch(() => {});
    return () => {
      isSubscribed = false;
    };
  }, [selectedType, user, isAuthLoading]);

  useEffect(() => {
    const request = new AbortController();
    refreshItems(request.signal);
    return () => request.abort();
  }, [refreshItems]);

  const secondaryFilterCount =
    (selectedSubcategory !== "all" ? 1 : 0) +
    (archived ? 1 : 0) +
    (favorites ? 1 : 0) +
    (tag.trim() ? 1 : 0) +
    (collection.trim() ? 1 : 0);

  const hasActiveFilters =
    selectedType !== "all" ||
    selectedSubcategory !== "all" ||
    selectedStatus !== "all" ||
    selectedVerification !== "all" ||
    searchQuery.trim() !== "" || archived || favorites || Boolean(tag.trim() || collection.trim());

  const hasActiveItems = items.some(isProcessing);
  useEffect(() => {
    if (!hasActiveItems) return;
    const request = new AbortController();
    const timer = setInterval(() => {
      refreshItems(request.signal, true);
    }, 6000);
    return () => {
      request.abort();
      clearInterval(timer);
    };
  }, [hasActiveItems, refreshItems]);

  // Confirming a match is a human action recorded separately from AI
  // confidence, so it lives in the evidence drawer next to the original.
  const handleVerifyItem = async () => {
    if (!selectedItemDetail) return;
    setIsVerifying(true);
    try {
      const updated = await verifyLibraryItem(selectedItemDetail.id);
      setSelectedItemDetail((prev) => (prev ? { ...prev, ...updated } : prev));
      reloadItems();
      showToast("Marked as verified.");
    } catch (err) {
      showToast(
        "Failed to verify: " + (err instanceof Error ? err.message : String(err)),
        "error"
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleLoadAvailableSources = async () => {
    try {
      const res = await getSourceAssets({ limit: 50 });
      const rawSources = res?.items || [];
      // Screenshots already attached to this item must not be offered again;
      // picking one used to fail with an opaque 500.
      const linkedIds = new Set(
        (selectedItemDetail?.sources || []).map((source) => source.id)
      );
      const linkable = (Array.isArray(rawSources) ? rawSources : []).filter(
        (source) => !linkedIds.has(source.id)
      );
      setAvailableSources(linkable);
      if (linkable.length === 0) {
        showToast("Every saved screenshot is already attached to this item.", "error");
        return;
      }
      if (linkable.length > 0) {
        setSelectedSourceToLink(linkable[0].id);
      }
      setIsLinkingOpen(true);
    } catch (e) {
      console.error("Failed to load available sources", e);
    }
  };

  // Delete Confirmation & Toast state
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "item" | "unlink";
    id: string;
    title: string;
    assetId?: string;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const handleLinkSource = async () => {
    if (!selectedItemDetail || !selectedSourceToLink) return;
    setIsLinkingLoading(true);
    try {
      await linkSourceToLibraryItem(selectedItemDetail.id, selectedSourceToLink);
      const updated = await getLibraryItemDetail(selectedItemDetail.id);
      setSelectedItemDetail(updated);
      reloadItems();
      setIsLinkingOpen(false);
      showToast("Screenshot successfully linked to item.");
    } catch (err) {
      showToast("Failed to link screenshot: " + (err instanceof Error ? err.message : String(err)), "error");
    } finally {
      setIsLinkingLoading(false);
    }
  };

  const promptUnlinkSource = (assetId: string) => {
    if (!selectedItemDetail) return;
    setDeleteTarget({
      type: "unlink",
      id: selectedItemDetail.id,
      title: selectedItemDetail.title,
      assetId,
    });
  };

  const promptDeleteItem = (itemId: string, itemTitle: string) => {
    setDeleteTarget({
      type: "item",
      id: itemId,
      title: itemTitle,
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.type === "item") {
        await deleteLibraryItem(deleteTarget.id);
        reloadItems();
        if (selectedItemDetail?.id === deleteTarget.id) {
          setSelectedItemDetail(null);
        }
        showToast(`"${deleteTarget.title}" was removed from your library.`);
      } else if (deleteTarget.type === "unlink" && deleteTarget.assetId) {
        await unlinkSourceFromLibraryItem(deleteTarget.id, deleteTarget.assetId);
        const updated = await getLibraryItemDetail(deleteTarget.id);
        setSelectedItemDetail(updated);
        reloadItems();
        showToast("Screenshot unlinked successfully.");
      }
      setDeleteTarget(null);
    } catch (err) {
      showToast("Operation failed: " + (err instanceof Error ? err.message : String(err)), "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStatusChange = async (itemId: string, newStatusVal: ConsumptionStatus) => {
    try {
      await updateLibraryItem(itemId, { consumption_status: newStatusVal });
      reloadItems();
      if (selectedItemDetail?.id === itemId) {
        setSelectedItemDetail((prev) => (prev ? { ...prev, consumption_status: newStatusVal } : null));
      }
    } catch {
      showToast("Couldn’t update the status. Try again.", "error");
    }
  };

  const handleRatingChange = async (itemId: string, rating: number) => {
    try {
      await updateLibraryItem(itemId, { user_rating: rating });
      reloadItems();
      if (selectedItemDetail?.id === itemId) {
        setSelectedItemDetail((prev) => (prev ? { ...prev, user_rating: rating } : null));
      }
    } catch {
      showToast("Couldn’t save the rating. Try again.", "error");
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    const item = items.find((i) => i.id === itemId);
    promptDeleteItem(itemId, item?.title || "this item");
  };

  const handleCreateManualItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    try {
      const created = await createLibraryItem({
        title: newTitle.trim(),
        creator: newCreator.trim() || undefined,
        content_type: newType,
        subcategory: newSubcategory.trim() || undefined,
        direct_url: newDirectUrl.trim() || undefined,
        consumption_status: newStatus,
        overview: newOverview.trim() || undefined,
      });
      reloadItems();
      setIsAddModalOpen(false);
      setNewTitle("");
      setNewCreator("");
      setNewSubcategory("");
      setNewDirectUrl("");
      setNewStatus("want_to_consume");
      setNewOverview("");
      showToast(`"${created.title}" added to your library!`);
    } catch (err) {
      showToast("Failed to create item: " + (err instanceof Error ? err.message : String(err)), "error");
    }
  };

  const handleOpenEdit = useCallback((item: LibraryItem) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditCreator(item.creator || "");
    setEditType(item.content_type);
    setEditSubcategory(item.subcategory || "");
    setEditDirectUrl(item.direct_url || "");
    setEditStatus(item.consumption_status);
    setEditOverview(item.overview || "");
    setEditRating(item.user_rating || 0);
  }, []);

  useEffect(() => {
    const id = editId || inspectId;
    if (!user || !id || isAuthLoading) return;
    let active = true;
    void getLibraryItemDetail(id).then((item) => {
      if (!active) return;
      if (editId) handleOpenEdit(item);
      else setSelectedItemDetail(item);
    }).catch(() => {
      if (active) setItemToolFailed(true);
    });
    return () => { active = false; };
  }, [editId, inspectId, isAuthLoading, user, handleOpenEdit]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || !editTitle.trim()) return;

    setIsUpdating(true);
    try {
      const updated = await updateLibraryItem(editingItem.id, {
        title: editTitle.trim(),
        creator: editCreator.trim() || null,
        content_type: editType,
        subcategory: editSubcategory.trim() || null,
        direct_url: editDirectUrl.trim() || null,
        consumption_status: editStatus,
        overview: editOverview.trim() || null,
        user_rating: editRating > 0 ? editRating : null,
        verification_status: "verified",
      });
      reloadItems();
      if (selectedItemDetail?.id === editingItem.id) {
        setSelectedItemDetail((prev) =>
          prev
            ? {
                ...prev,
                ...updated,
                screenshot_url: updated.screenshot_url ?? prev.screenshot_url,
              }
            : null
        );
      }
      setEditingItem(null);
      showToast(`"${updated.title}" updated successfully.`);
    } catch (err) {
      showToast("Failed to update item: " + (err instanceof Error ? err.message : String(err)), "error");
    } finally {
      setIsUpdating(false);
    }
  };

  const getTypeBadge = (type: ContentType) => {
    switch (type) {
      case "book":
        return {
          icon: <BookOpen className="h-3.5 w-3.5 text-amber-800" />,
          label: "Book",
          bg: "bg-amber-100 text-amber-900 border-amber-300",
        };
      case "youtube_video":
        return {
          icon: <Video className="h-3.5 w-3.5 text-red-700" />,
          label: "YouTube",
          bg: "bg-red-100 text-red-800 border-red-200",
        };
      case "movie":
        return {
          icon: <Film className="h-3.5 w-3.5 text-purple-700" />,
          label: "Movie",
          bg: "bg-purple-100 text-purple-800 border-purple-200",
        };
      case "tv_show":
        return {
          icon: <Tv className="h-3.5 w-3.5 text-blue-700" />,
          label: "TV Show",
          bg: "bg-blue-100 text-blue-800 border-blue-200",
        };
      case "course":
        return {
          icon: <GraduationCap className="h-3.5 w-3.5 text-emerald-800" />,
          label: "Course",
          bg: "bg-emerald-100 text-emerald-900 border-emerald-300",
        };
      case "podcast":
        return {
          icon: <Podcast className="h-3.5 w-3.5 text-orange-800" />,
          label: "Podcast",
          bg: "bg-orange-100 text-orange-900 border-orange-200",
        };
      case "article":
        return {
          icon: <Newspaper className="h-3.5 w-3.5 text-orange-700" />,
          label: "Substack / Article",
          bg: "bg-orange-100 text-orange-900 border-orange-300",
        };
      case "newsletter":
        return {
          icon: <Mail className="h-3.5 w-3.5 text-sky-700" />,
          label: "Newsletter",
          bg: "bg-sky-100 text-sky-900 border-sky-300",
        };
      default:
        return {
          icon: <Folder className="h-3.5 w-3.5 text-stone-700" />,
          label: "Media",
          bg: "bg-stone-100 text-stone-800 border-stone-200",
        };
    }
  };

  const typeTabs = [
    { label: "All items", value: "all", icon: LayoutGrid },
    { label: "Books", value: "book", icon: BookOpen },
    { label: "YouTube", value: "youtube_video", icon: Video },
    { label: "Movies", value: "movie", icon: Film },
    { label: "TV", value: "tv_show", icon: Tv },
    { label: "Courses", value: "course", icon: GraduationCap },
    { label: "Podcasts", value: "podcast", icon: Podcast },
    { label: "Articles", value: "article", icon: Newspaper },
    { label: "Newsletters", value: "newsletter", icon: Mail },
    { label: "Other", value: "other", icon: Folder },
  ];

  const clearFilters = () => {
    setPage(1);
    setSelectedType("all");
    setSelectedSubcategory("all");
    setSelectedStatus("all");
    setSelectedVerification("all");
    setSearchQuery("");
    setArchived(false);
    setFavorites(false);
    setTag("");
    setCollection("");
    window.history.replaceState({}, "", "/library");
  };

  return (
    <AuthGuard featureName="My Media Library">
      <div className="flex min-h-screen bg-stone-50 text-stone-900">
      <Sidebar showingReview={selectedVerification === "needs_review"} />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          searchQuery={searchQuery}
          onSearchChange={(value) => {
            setPage(1);
            setSearchQuery(value);
          }}
          onOpenUpload={() => setIsUploadOpen(true)}
          onOpenAskAI={() => setIsAskAIOpen(true)}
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

          {/* Header & Primary Actions */}
          <section className="mm-page-intro" aria-labelledby="library-heading">
            <div>
              <span className="mm-eyebrow"><BookOpen size={14} aria-hidden="true" /> Your collection</span>
              <h1 id="library-heading" className="mm-page-title">
                My Media Library
              </h1>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-stone-600 sm:text-base">
                Find what you saved, track what you’re enjoying, and review new matches in one place.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="mm-secondary"
              >
                <Plus className="h-4 w-4" />
                <span>Manual Entry</span>
              </button>

              <button
                type="button"
                onClick={() => setIsUploadOpen(true)}
                className="mm-primary"
              >
                <ImageIcon className="h-4 w-4" />
                <span>Add from Screenshot</span>
              </button>
            </div>
          </section>

          <section className="mm-surface space-y-3 px-4 py-4 sm:px-5" aria-label="Media categories">
            <p className="text-xs font-semibold tracking-wide text-stone-600">Browse by format</p>
            <div role="group" aria-label="Media format" className="flex flex-wrap gap-1.5">
              {typeTabs.map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selectedType === value}
                  onClick={() => {
                    setPage(1);
                    setSelectedType(value);
                    setSelectedSubcategory("all");
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-transparent px-2.5 text-xs font-semibold text-stone-600 transition-colors hover:bg-stone-100 hover:text-stone-900 aria-pressed:border-amber-200 aria-pressed:bg-amber-100 aria-pressed:text-amber-800 sm:px-3"
                >
                  <Icon size={15} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </section>

          {/* Secondary filters stay out of the way until asked for. */}
          {filtersOpen && subcategories.length > 0 && (
            <div className="p-3.5 rounded-2xl bg-white border border-stone-200 shadow-sm space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
                <Tag className="h-3.5 w-3.5 text-amber-600" />
                <span>Topic & Subcategory Filter:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    setPage(1);
                    setSelectedSubcategory("all");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                    selectedSubcategory === "all"
                      ? "bg-stone-900 text-white border-stone-900 shadow-sm"
                      : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-200"
                  }`}
                >
                  All Topics
                </button>
                {subcategories.map((subcat) => {
                  const isSubActive = selectedSubcategory === subcat;
                  return (
                    <button
                      key={subcat}
                      onClick={() => {
                        setPage(1);
                        setSelectedSubcategory(subcat);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border ${
                        isSubActive
                          ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                          : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-200 hover:text-stone-900"
                      }`}
                    >
                      {subcat}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filter Bar (Status & View Mode) */}
          <div className="mm-surface flex flex-wrap items-center justify-between gap-3 p-3 text-sm sm:p-4" aria-label="Library filters">
            <div className="flex items-center gap-3 flex-wrap">
              <SlidersHorizontal size={16} className="hidden text-stone-500 lg:block" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">Status:</span>
                <CustomSelect
                  value={selectedStatus}
                  onChange={(value) => {
                    setPage(1);
                    setSelectedStatus(value);
                  }}
                  options={STATUS_FILTER_OPTIONS}
                  size="sm"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">Sort:</span>
                <CustomSelect
                  value={sortBy}
                  onChange={(value) => {
                    setPage(1);
                    setSortBy(value);
                  }}
                  options={SORT_OPTIONS}
                  size="sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPage(1);
                    setSortOrder((prev) => (prev === "asc" ? "desc" : "asc"));
                  }}
                  title={sortOrder === "asc" ? "Ascending — click for descending" : "Descending — click for ascending"}
                  aria-label={sortOrder === "asc" ? "Sort ascending" : "Sort descending"}
                  className="p-2 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 hover:text-stone-900 transition-colors cursor-pointer"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-stone-500 uppercase tracking-wider">Review:</span>
                <CustomSelect
                  value={selectedVerification}
                  onChange={(value) => {
                    setPage(1);
                    setSelectedVerification(value);
                  }}
                  options={VERIFICATION_FILTER_OPTIONS}
                  size="sm"
                  aria-label="Review status"
                />
              </div>
              <button
                type="button"
                aria-expanded={filtersOpen}
                aria-controls="library-more-filters"
                onClick={() => setFiltersOpen((open) => !open)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-700 transition-colors hover:border-amber-300 hover:bg-amber-50"
              >
                <Filter size={14} aria-hidden="true" />
                {filtersOpen ? "Hide filters" : "More filters"}
                {secondaryFilterCount > 0 && (
                  <span className="grid size-4 place-items-center rounded-full bg-amber-600 text-[10px] font-bold text-white">
                    {secondaryFilterCount}
                  </span>
                )}
              </button>
              {hasActiveFilters && (
                <button type="button" onClick={clearFilters} className="min-h-9 rounded-md px-2 text-xs font-semibold text-amber-700 hover:bg-amber-50">
                  Reset
                </button>
              )}
            </div>

            <div role="group" aria-label="Library view" className="flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                title="Grid view"
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
                className={`p-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-white text-stone-900 shadow-xs"
                    : "text-stone-500 hover:text-stone-900"
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                title="List view"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
                className={`p-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-white text-stone-900 shadow-xs"
                    : "text-stone-500 hover:text-stone-900"
                }`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
          </div>

          {filtersOpen && (
          <div className="mm-surface flex flex-wrap items-end gap-3 p-4" aria-label="Library organization filters" role="group">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={archived ? "mm-primary" : "mm-secondary"} aria-pressed={archived} onClick={() => { setPage(1); setArchived((value) => !value); }}>
                {archived ? "Archived items" : "Show archived"}
              </button>
              <button type="button" className={favorites ? "mm-primary" : "mm-secondary"} aria-pressed={favorites} onClick={() => { setPage(1); setFavorites((value) => !value); }}>
                Favorites only
              </button>
            </div>
            <label className="grid min-w-0 max-w-full gap-1 text-xs font-semibold text-stone-600">Filter by tag
              <input maxLength={48} value={tag} placeholder="Exact tag" onChange={(event) => { setPage(1); setTag(event.target.value); }} className="h-10 w-full rounded-lg border border-stone-300 px-3 text-sm font-normal text-stone-900 focus-visible:outline-2 focus-visible:outline-[#5344dc]" />
            </label>
            <label className="grid min-w-0 max-w-full gap-1 text-xs font-semibold text-stone-600">Filter by collection
              <input maxLength={48} value={collection} placeholder="Exact collection" onChange={(event) => { setPage(1); setCollection(event.target.value); }} className="h-10 w-full rounded-lg border border-stone-300 px-3 text-sm font-normal text-stone-900 focus-visible:outline-2 focus-visible:outline-[#5344dc]" />
            </label>
          </div>
          )}

          {total > 0 && (
            <nav aria-label="Library pagination" className="mm-surface flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <p aria-live="polite" className="text-sm text-stone-700">
                {isLoading ? `Loading page ${page}…` : `Showing ${offset + 1}–${offset + items.length} of ${total}`}
              </p>
              {pageCount > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="mm-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isLoading || page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous
                  </button>
                  <span className="px-1 text-sm text-stone-700">Page {page} of {pageCount}</span>
                  <button
                    type="button"
                    className="mm-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={isLoading || page >= pageCount}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </div>
              )}
            </nav>
          )}

          {/* Library Content */}
          {isLoading ? (
            <div role="status" className="mm-empty text-stone-600">
              <div className="w-8 h-8 border-3 border-amber-600 border-t-transparent rounded-full animate-spin" />
              <p className="text-sm font-medium">Opening your library...</p>
            </div>
          ) : loadFailed ? (
            <div role="alert" className="mm-empty">
              <h2 className="text-xl font-semibold tracking-tight">Couldn’t load the library</h2>
              <p className="text-sm text-stone-600">Your saved items haven’t changed. Try loading them again.</p>
              <button type="button" className="mm-secondary" onClick={reloadItems}>Try again</button>
            </div>
          ) : items.length === 0 ? (
            <div className="mm-empty">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 flex items-center justify-center text-amber-700">
                <BookOpen className="h-7 w-7" />
              </div>
              {hasActiveFilters ? (
                <>
                  <div className="max-w-md mx-auto space-y-1">
                    <h3 className="text-lg font-bold text-stone-900">
                      Nothing matches these filters
                    </h3>
                    <p className="text-sm text-stone-600">
                      {selectedVerification === "needs_review"
                        ? "Nothing is waiting for review right now. Every identified item has been confirmed."
                        : "Adjust the filters or search term to see other items in your library."}
                    </p>
                  </div>
                  <button
                    onClick={clearFilters}
                    className="mm-secondary"
                  >
                    <X className="h-4 w-4" />
                    <span>Clear Filters</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="max-w-md mx-auto space-y-1">
                    <h3 className="text-lg font-bold text-stone-900">
                      Your library shelf is ready
                    </h3>
                    <p className="text-sm text-stone-600">
                      Take a screenshot of any book cover, YouTube video, or movie poster and drop it here. MediaMind will organize it and give you the direct link.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsUploadOpen(true)}
                    className="mm-primary"
                  >
                    <Plus className="h-4 w-4 stroke-[3]" />
                    <span>Add Your First Screenshot</span>
                  </button>
                </>
              )}
            </div>
          ) : viewMode === "grid" ? (
            /* Grid View */
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4 lg:gap-5">
              {items.map((item) => {
                const badge = getTypeBadge(item.content_type);
                const linkInfo = describeDirectLink(item.direct_url);

                return (
                  <div
                    key={item.id}
                    className="mm-interactive-surface group flex min-w-0 flex-col justify-between gap-4 p-4 lg:p-5"
                  >
                    <div>
                      {/* Top Badges */}
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${badge.bg}`}>
                            {badge.icon}
                            <span>{badge.label}</span>
                          </span>
                          {item.subcategory && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200">
                              {item.subcategory}
                            </span>
                          )}
                          {item.verification_status === "needs_review" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                              <Sparkles className="h-3 w-3" />
                              Needs Review
                            </span>
                          )}
                          <ProcessingBadge item={item} />
                        </div>

                        <CustomSelect
                          value={item.consumption_status}
                          onChange={(val) =>
                            handleStatusChange(item.id, val as ConsumptionStatus)
                          }
                          options={CARD_STATUS_OPTIONS}
                          size="xs"
                        />
                      </div>

                      {/* Real Cover Photo / Focused Thumbnail with Fail-Safe Screenshot Fallback */}
                      <MediaItemThumbnail
                        item={item}
                        onInspect={() =>
                          setViewerImage({
                            url: item.screenshot_url || item.cover_image_url || "",
                            fallbackUrl:
                              item.screenshot_url &&
                              item.cover_image_url &&
                              item.screenshot_url !== item.cover_image_url
                                ? item.cover_image_url
                                : undefined,
                            title: item.title,
                          })
                        }
                        viewMode="grid"
                        badge={badge}
                      />

                      {/* Title & Creator */}
                      <h4 className="text-lg font-semibold leading-snug tracking-tight text-stone-900">
                        <Link href={`/library/${encodeURIComponent(item.id)}`} className="group/title flex w-full items-start justify-between gap-2 rounded-sm text-left hover:text-amber-700">
                          <span className="line-clamp-2">{item.title}</span>
                          <ArrowRight className="mt-1 size-4 shrink-0 text-stone-400 transition-transform group-hover/title:translate-x-0.5 group-hover/title:text-amber-700" aria-hidden="true" />
                        </Link>
                      </h4>
                      <p className="text-xs font-semibold text-stone-600 line-clamp-1 mt-1">
                        {item.creator || "Unknown author/creator"}
                        {item.release_year ? ` (${item.release_year})` : ""}
                      </p>

                      {item.overview && (
                        <p className="text-xs text-stone-500 line-clamp-2 mt-2 leading-relaxed">
                          {item.overview}
                        </p>
                      )}
                    </div>

                    {/* Direct Link Button */}
                    <div className="space-y-3 pt-2 border-t border-stone-100">
                      {item.direct_url ? (
                        <a
                          href={item.direct_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-all shadow-sm group/btn"
                        >
                          <span>{linkInfo.label}</span>
                          <ExternalLink className="h-3.5 w-3.5 group-hover/btn:translate-x-0.5 group-hover/btn:-translate-y-0.5 transition-transform" />
                        </a>
                      ) : (
                        <div className="text-[11px] text-stone-400 italic text-center py-1">
                          No direct link available
                        </div>
                      )}

                      {/* Footer: Rating & Actions */}
                      <div className="flex items-center justify-between text-xs pt-1">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((starVal) => {
                            const currentStars = item.user_rating ? Math.round(item.user_rating / 2) : 0;
                            const isFilled = starVal <= currentStars;
                            return (
                              <button
                                key={starVal}
                                onClick={() => handleRatingChange(item.id, starVal * 2)}
                                className="p-0.5 hover:scale-110 transition-transform cursor-pointer"
                                title={`Rate ${starVal * 2}/10`}
                              >
                                <Star
                                  className={`h-3.5 w-3.5 ${
                                    isFilled
                                      ? "text-amber-500 fill-amber-500"
                                      : "text-stone-300 hover:text-amber-400"
                                  }`}
                                />
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            title="Edit details"
                            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          {(item.screenshot_url || item.cover_image_url) && <button
                            type="button"
                            onClick={() =>
                              setViewerImage({
                                url: item.screenshot_url || item.cover_image_url || "",
                                fallbackUrl:
                                  item.screenshot_url &&
                                  item.cover_image_url &&
                                  item.screenshot_url !== item.cover_image_url
                                    ? item.cover_image_url
                                    : undefined,
                                title: item.title,
                              })
                            }
                            title="Inspect screenshot"
                            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 transition-colors cursor-pointer"
                          >
                            <ImageIcon className="h-4 w-4" />
                          </button>}
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item.id)}
                            title="Remove from library"
                            className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* List View */
            <div className="mm-surface divide-y divide-stone-100">
              {items.map((item) => {
                const badge = getTypeBadge(item.content_type);
                const linkInfo = describeDirectLink(item.direct_url);

                return (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-stone-50/80 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      {/* Real Photo Thumbnail */}
                      <MediaItemThumbnail
                        item={item}
                        onInspect={() =>
                          setViewerImage({
                            url: item.screenshot_url || item.cover_image_url || "",
                            fallbackUrl:
                              item.screenshot_url &&
                              item.cover_image_url &&
                              item.screenshot_url !== item.cover_image_url
                                ? item.cover_image_url
                                : undefined,
                            title: item.title,
                          })
                        }
                        viewMode="list"
                        badge={badge}
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            href={`/library/${encodeURIComponent(item.id)}`}
                            className="min-w-0 truncate rounded-sm text-left text-sm font-semibold text-stone-900 hover:text-amber-700"
                          >
                            {item.title}
                          </Link>
                          {item.subcategory && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-stone-100 text-stone-700 border border-stone-200">
                              {item.subcategory}
                            </span>
                          )}
                          {item.verification_status === "needs_review" && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300">
                              <Sparkles className="h-3 w-3" />
                              Needs Review
                            </span>
                          )}
                          <ProcessingBadge item={item} />
                        </div>
                        <p className="text-xs text-stone-600 truncate mt-0.5">
                          {item.creator || "Unknown creator"}
                          {item.release_year ? ` • ${item.release_year}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 self-end md:self-auto flex-wrap">
                      {item.direct_url && (
                        <a
                          href={item.direct_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-colors"
                        >
                          <span>{linkInfo.isSearch ? linkInfo.label : "Open Link"}</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}

                      <CustomSelect
                        value={item.consumption_status}
                        onChange={(val) =>
                          handleStatusChange(item.id, val as ConsumptionStatus)
                        }
                        options={CARD_STATUS_OPTIONS}
                        size="xs"
                      />

                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        title="Edit details"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item.id)}
                        title="Remove from library"
                        className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {/* Manual Add Modal */}
      {isAddModalOpen && (
        <ModalShell onClose={() => setIsAddModalOpen(false)} labelledBy="manual-entry-title" className="mm-panel max-w-lg space-y-4 p-5 sm:p-7">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <h3 id="manual-entry-title" className="flex items-center gap-2 text-xl font-semibold tracking-tight text-stone-900">
                <Plus className="h-5 w-5 text-amber-600" />
                <span>Manual Media Entry</span>
              </h3>
              <button
                type="button"
                aria-label="Close manual entry"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateManualItem} className="space-y-4">
              <div>
                <label htmlFor="manual-media-title" className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Title *
                </label>
                <input id="manual-media-title" data-initial-focus
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Atomic Habits, Inception, or Python Tutorial"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Author / Creator
                  </label>
                  <input
                    type="text"
                    value={newCreator}
                    onChange={(e) => setNewCreator(e.target.value)}
                    placeholder="e.g. James Clear"
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Category
                  </label>
                  <CustomSelect
                    value={newType}
                    onChange={(val) => setNewType(val as ContentType)}
                    options={CONTENT_TYPE_SELECT_OPTIONS}
                    size="md"
                    className="w-full"
                    buttonClassName="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Subcategory / Topic
                  </label>
                  <input
                    type="text"
                    value={newSubcategory}
                    onChange={(e) => setNewSubcategory(e.target.value)}
                    placeholder="e.g. Psychology, Habits, Money"
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Status
                  </label>
                  <CustomSelect
                    value={newStatus}
                    onChange={(val) => setNewStatus(val as ConsumptionStatus)}
                    options={CARD_STATUS_OPTIONS}
                    size="md"
                    className="w-full"
                    buttonClassName="w-full"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Direct Web Link (Optional)
                </label>
                <input
                  type="text"
                  value={newDirectUrl}
                  onChange={(e) => setNewDirectUrl(e.target.value)}
                  placeholder="https://... or www.example.com"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Notes / Overview
                </label>
                <textarea
                  rows={2}
                  value={newOverview}
                  onChange={(e) => setNewOverview(e.target.value)}
                  placeholder="Key thoughts or notes..."
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-stone-600 hover:text-stone-900 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold shadow-sm"
                >
                  Save to Library
                </button>
              </div>
            </form>
        </ModalShell>
      )}

      {/* Quick Edit Modal */}
      {editingItem && (
        <ModalShell onClose={() => { if (!isUpdating) setEditingItem(null); }} labelledBy="edit-item-title" className="mm-panel max-w-lg space-y-4 p-5 sm:p-7">
            <div className="flex items-center justify-between pb-3 border-b border-stone-100">
              <h3 id="edit-item-title" className="flex items-center gap-2 text-xl font-semibold tracking-tight text-stone-900">
                <Edit3 className="h-5 w-5 text-amber-600" />
                <span>Edit Library Item</span>
              </h3>
              <button
                type="button"
                aria-label="Close edit form"
                onClick={() => setEditingItem(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label htmlFor="edit-media-title" className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Title *
                </label>
                <input id="edit-media-title" data-initial-focus
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="e.g. Atomic Habits, Inception, or Python Tutorial"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Author / Creator
                  </label>
                  <input
                    type="text"
                    value={editCreator}
                    onChange={(e) => setEditCreator(e.target.value)}
                    placeholder="e.g. James Clear"
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Category
                  </label>
                  <CustomSelect
                    value={editType}
                    onChange={(val) => setEditType(val as ContentType)}
                    options={CONTENT_TYPE_SELECT_OPTIONS}
                    size="md"
                    className="w-full"
                    buttonClassName="w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Subcategory / Topic
                  </label>
                  <input
                    type="text"
                    value={editSubcategory}
                    onChange={(e) => setEditSubcategory(e.target.value)}
                    placeholder="e.g. Psychology, Habits, Money"
                    className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                    Status
                  </label>
                  <CustomSelect
                    value={editStatus}
                    onChange={(val) => setEditStatus(val as ConsumptionStatus)}
                    options={CARD_STATUS_OPTIONS}
                    size="md"
                    className="w-full"
                    buttonClassName="w-full"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Direct Web Link
                </label>
                <input
                  type="text"
                  value={editDirectUrl}
                  onChange={(e) => setEditDirectUrl(e.target.value)}
                  placeholder="https://... or www.example.com"
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  My Rating
                </label>
                <div className="flex items-center gap-1.5 py-1">
                  {[1, 2, 3, 4, 5].map((starVal) => {
                    const currentStars = editRating ? Math.round(editRating / 2) : 0;
                    const isFilled = starVal <= currentStars;
                    return (
                      <button
                        type="button"
                        key={starVal}
                        onClick={() => setEditRating(starVal * 2)}
                        className="p-1 hover:scale-110 transition-transform cursor-pointer"
                        title={`Rate ${starVal * 2}/10`}
                      >
                        <Star
                          className={`h-5 w-5 ${
                            isFilled
                              ? "text-amber-500 fill-amber-500"
                              : "text-stone-300 hover:text-amber-400"
                          }`}
                        />
                      </button>
                    );
                  })}
                  {editRating > 0 && (
                    <span className="text-xs font-bold text-stone-600 ml-2">
                      {editRating}/10
                    </span>
                  )}
                  {editRating > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditRating(0)}
                      className="text-xs text-stone-400 hover:text-stone-600 ml-1 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                  Notes / Overview
                </label>
                <textarea
                  rows={3}
                  value={editOverview}
                  onChange={(e) => setEditOverview(e.target.value)}
                  placeholder="Key thoughts, notes, or takeaways..."
                  className="w-full bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-2 text-sm text-stone-900 focus:outline-none focus:border-amber-600 focus:bg-white"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  disabled={isUpdating}
                  className="px-4 py-2 rounded-xl text-stone-600 hover:text-stone-900 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUpdating}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isUpdating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
        </ModalShell>
      )}

      {itemToolFailed && (
        <div role="alert" className="fixed right-4 bottom-4 z-40 mx-4 rounded-xl border border-rose-200 bg-white p-4 text-sm text-rose-800 shadow-md">Couldn’t open the saved item tools.</div>
      )}
      {/* Detail & Evidence Drawer */}
      {selectedItemDetail && (
        <ModalShell onClose={() => setSelectedItemDetail(null)} labelledBy="library-detail-title" className="mm-panel mm-drawer space-y-6 p-5 sm:p-7">
          <div className="flex items-center justify-between pb-3 border-b border-stone-200">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700">
                Item Inspection & Evidence
              </span>
              <h2 id="library-detail-title" className="mt-1 wrap-anywhere text-2xl font-semibold tracking-tight text-stone-900">{selectedItemDetail.title}</h2>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => promptDeleteItem(selectedItemDetail.id, selectedItemDetail.title)}
                className="p-1.5 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                title="Delete item"
              >
                <Trash2 className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedItemDetail(null)}
                aria-label="Close library details" data-initial-focus
                className="p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Details & Link */}
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 items-center">
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                {selectedItemDetail.content_type.toUpperCase()}
              </span>
              {selectedItemDetail.subcategory && (
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-stone-100 text-stone-800 border border-stone-200">
                  {selectedItemDetail.subcategory}
                </span>
              )}
              <span className="text-xs text-stone-500 font-medium">
                {selectedItemDetail.creator || "Unknown creator"}
              </span>
            </div>

            {selectedItemDetail.verification_status === "needs_review" && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI match needs your review
                </p>
                <p className="text-xs text-amber-800">
                  Check the identified title against the preserved screenshot below before
                  trusting it. Confirming records your verification separately from the AI
                  confidence.
                </p>
                <button
                  type="button"
                  onClick={handleVerifyItem}
                  disabled={isVerifying}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-400 text-amber-900 text-xs font-bold hover:bg-amber-100 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isVerifying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  <span>Confirm as verified</span>
                </button>
              </div>
            )}

            {selectedItemDetail.direct_url && (
              <a
                href={selectedItemDetail.direct_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm shadow-sm transition-all"
              >
                <span>
                  {describeDirectLink(selectedItemDetail.direct_url, "Visit Direct Web Link").label}
                </span>
                <ExternalLink className="h-4 w-4" />
              </a>
            )}

            {selectedItemDetail.overview && (
              <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 text-sm text-stone-700 leading-relaxed">
                <p className="font-semibold text-xs text-stone-500 uppercase tracking-wider mb-1">
                  Overview Clue:
                </p>
                {selectedItemDetail.overview}
              </div>
            )}
          </div>

          {/* Screenshot Vault Proof */}
          <div className="space-y-3 pt-3 border-t border-stone-200">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-stone-900 flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-amber-600" />
                <span>{selectedItemDetail.sources?.some((source) => !canPreviewSource(source.mime_type)) ? "Preserved Original Sources" : "Preserved Original Screenshots"} ({(selectedItemDetail.sources || []).length})</span>
              </h4>
              <button
                type="button"
                onClick={handleLoadAvailableSources}
                className="text-xs text-amber-700 hover:text-amber-800 font-bold"
              >
                + Attach Original
              </button>
            </div>

            {isLinkingOpen && (
              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
                <span className="text-xs font-bold text-stone-800">Select an existing source:</span>
                <CustomSelect
                  value={selectedSourceToLink}
                  onChange={(val) => setSelectedSourceToLink(val)}
                  options={availableSources.map((s) => ({
                    value: s.id,
                    label: `${s.file_name} (${s.image_width || "?"}×${s.image_height || "?"}px)`,
                  }))}
                  size="sm"
                  className="w-full"
                  buttonClassName="w-full"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsLinkingOpen(false)}
                    className="px-3 py-1 text-xs text-stone-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleLinkSource}
                    disabled={isLinkingLoading}
                    className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Attach
                  </button>
                </div>
              </div>
            )}

            {(selectedItemDetail.sources || []).length === 0 ? (
              <p className="text-xs text-stone-500 italic p-4 bg-stone-50 rounded-xl border border-stone-200 text-center">
                No screenshots linked to this item yet.
              </p>
            ) : (
              <div className="space-y-4">
                {(selectedItemDetail.sources || []).map((src) => (
                  <div key={src.id} className="p-3 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                    <div className="flex items-center justify-between text-xs text-stone-600 font-semibold">
                      <span className="truncate">{src.file_name}</span>
                      <button
                        type="button"
                        onClick={() => promptUnlinkSource(src.id)}
                        className="text-stone-400 hover:text-rose-600 p-1 cursor-pointer"
                        title="Unlink"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {!canPreviewSource(src.mime_type) && <OriginalDownload id={src.id} filename={src.file_name} />}
                    {src.signed_url && canPreviewSource(src.mime_type) && (
                      <div
                        onClick={() => setViewerImage({ url: src.signed_url || "", title: src.file_name })}
                        className="rounded-xl overflow-hidden border border-stone-200 bg-white cursor-pointer group/img relative"
                        title="Click to inspect full resolution screenshot"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={resolveMediaUrl(src.signed_url)}
                          alt={src.file_name}
                          className="w-full object-contain max-h-72 group-hover/img:scale-[1.01] transition-transform"
                        />
                        <div className="absolute inset-0 bg-stone-900/0 group-hover/img:bg-stone-900/10 transition-colors flex items-center justify-center">
                          <span className="opacity-0 group-hover/img:opacity-100 transition-opacity px-3 py-1.5 rounded-lg bg-stone-900/80 text-white text-xs font-semibold backdrop-blur-xs flex items-center gap-1.5">
                            <ZoomIn className="h-3.5 w-3.5" />
                            <span>Click to Zoom & Inspect</span>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </ModalShell>
      )}
      {/* Ask Your Library AI Modal */}
      <AskLibraryModal
        isOpen={isAskAIOpen}
        onClose={() => setIsAskAIOpen(false)}
      />
      {/* Fullscreen Image Viewer Lightbox */}
      <ImageViewerModal
        isOpen={!!viewerImage}
        onClose={() => setViewerImage(null)}
        imageUrl={viewerImage?.url}
        fallbackUrl={viewerImage?.fallbackUrl}
        title={viewerImage?.title}
      />

      {/* Confirmation Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title={
          deleteTarget?.type === "item"
            ? "Remove Item from Library?"
            : "Unlink Screenshot?"
        }
        description={
          deleteTarget?.type === "item" ? (
            <div className="space-y-2">
              <p>
                Are you sure you want to remove{" "}
                <span className="font-semibold text-stone-900">
                  &lsquo;{deleteTarget.title}&rsquo;
                </span>{" "}
                from your library?
              </p>
              <p className="text-[11px] text-stone-500">
                Your original screenshots remain safely preserved in your vault and can be reviewed again anytime.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p>
                Are you sure you want to unlink this screenshot from{" "}
                <span className="font-semibold text-stone-900">
                  &lsquo;{deleteTarget?.title}&rsquo;
                </span>
                ?
              </p>
              <p className="text-[11px] text-stone-500">
                The original screenshot will remain safely preserved in your vault.
              </p>
            </div>
          )
        }
        confirmText={
          deleteTarget?.type === "item" ? "Remove Item" : "Unlink Screenshot"
        }
        variant={deleteTarget?.type === "item" ? "danger" : "warning"}
        icon={deleteTarget?.type === "item" ? "trash" : "unlink"}
        isLoading={isDeleting}
      />

      {/* Quick Screenshot Upload Modal */}
      <QuickUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onUploadSuccess={reloadItems}
      />
    </div>
    </AuthGuard>
  );
}
