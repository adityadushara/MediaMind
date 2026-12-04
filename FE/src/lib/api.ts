import {
  HealthStatus,
  LibraryItemListResponse,
  LibraryStats,
  LibraryItem,
  LibraryItemDetail,
  IntelligenceMode,
  IntelligenceResponse,
  ProcessingJob,
  SourceAssetListResponse,
  SourceAssetDetail,
  UserProfile,
  AccountProfile,
  ItemReview,
  ReviewCounts,
  CandidateListResponse,
  IdentificationCandidate,
  CandidateUpdateRequest,
  ReviewAcceptRequest,
  RAGQueryRequest,
  RAGQueryResponse,
} from "@/types";
import type { NewsArticle, NewsArticlePage, NewsBriefing, NewsBriefingPage, NewsFilters, NewsSourceStatus } from "@/types/news";
import type {
  AutomationRule,
  AutomationRuleCreate,
  AutomationRulePage,
  AutomationRuleUpdate,
  AutomationRunPage,
  NotificationPage,
  SettingsPreferences,
  SettingsResponse,
} from "@/types/automations";

const API_BASE = process.env.NEXT_PUBLIC_API_URL !== undefined ? process.env.NEXT_PUBLIC_API_URL : "";

let cachedAccessToken: string | null = null;
let activeUserId: string | null = null;
let cacheGeneration = 0;

export function setCachedAccessToken(token: string | null, userId: string | null = null): void {
  if (activeUserId !== userId) {
    activeUserId = userId;
    cacheGeneration++;
    getCache.clear();
    inflightGets.clear();
  }
  cachedAccessToken = token;
}

/**
 * Media URLs carry the access token because <img> cannot send headers. The
 * token is cached after sign-in, but an image can render before that happens;
 * awaiting this before building the URL avoids a 401 that never retries.
 */
export async function ensureAccessToken(): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  if (typeof window === "undefined") return null;
  try {
    const { supabase, isSupabaseConfigured } = await import("@/lib/supabase/client");
    if (!isSupabaseConfigured) return null;
    const { data } = await supabase.auth.getSession();
    cachedAccessToken = data.session?.access_token ?? null;
  } catch {
    return null;
  }
  return cachedAccessToken;
}

function getAuthHeaders(): Record<string, string> {
  return cachedAccessToken ? { Authorization: `Bearer ${cachedAccessToken}` } : {};
}

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return "";
  let fullUrl = url.trim();

  // Upgrade Google Books and external insecure http to https
  if (fullUrl.startsWith("http://books.google.com/")) {
    fullUrl = fullUrl.replace("http://books.google.com/", "https://books.google.com/");
  } else if (fullUrl.startsWith("http://") && !fullUrl.includes("localhost") && !fullUrl.includes("127.0.0.1")) {
    fullUrl = fullUrl.replace("http://", "https://");
  }

  if (
    !fullUrl.startsWith("http://") &&
    !fullUrl.startsWith("https://") &&
    !fullUrl.startsWith("data:") &&
    !fullUrl.startsWith("blob:")
  ) {
    fullUrl = `${API_BASE}${fullUrl.startsWith("/") ? "" : "/"}${fullUrl}`;
  }

  if (cachedAccessToken && typeof window !== "undefined") {
    try {
      const media = new URL(fullUrl, window.location.origin);
      const trusted = new URL(API_BASE || "/", window.location.origin);
      const mediaPath = `${trusted.pathname.replace(/\/$/, "")}/api/v1/assets/media/`;
      if (media.origin === trusted.origin && media.pathname.startsWith(mediaPath) &&
          !media.username && !media.password && !media.searchParams.has("token")) {
        media.searchParams.set("token", cachedAccessToken);
        return media.href;
      }
    } catch {
      return fullUrl;
    }
  }

  return fullUrl;
}

async function parseErrorDetail(res: Response, fallbackPrefix: string): Promise<string> {
  const errorBody = await res.text().catch(() => "");
  let detail = "";
  try {
    const parsed = JSON.parse(errorBody) as { detail?: unknown; error?: unknown };
    if (typeof parsed.detail === "string") detail = parsed.detail;
    else if (typeof parsed.error === "string") detail = parsed.error;
  } catch {
    detail = errorBody;
  }
  return detail || `${fallbackPrefix} (${res.status} ${res.statusText})`;
}

export class ApiResponseError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Short-lived GET cache.
 *
 * Every page used to refetch library, jobs, stats and subcategories from
 * scratch on each navigation, so moving between pages meant staring at
 * spinners while four serverless round trips completed. Reads are now served
 * from memory for a few seconds and refetched only when stale; mutations call
 * `invalidateApiCache` so the next read is fresh.
 */
const GET_CACHE_TTL_MS = 20_000;
/** Beyond this age cached data is no longer safe to paint even briefly. */
const GET_CACHE_MAX_STALE_MS = 30 * 60_000;
const CACHE_UPDATED_EVENT = "mediamind:api-cache-updated";
const getCache = new Map<string, { at: number; data: unknown }>();
const inflightGets = new Map<string, Promise<unknown>>();

/** Drop cached reads so the next request fetches from the server. */
export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    getCache.clear();
    return;
  }
  for (const key of Array.from(getCache.keys())) {
    if (key.startsWith(prefix)) getCache.delete(key);
  }
}

/**
 * Keep cached reads but mark them stale. The next render paints the last known
 * data immediately and refreshes in the background, so a page never blocks on
 * serverless round trips just because something changed elsewhere.
 */
export function markApiCacheStale(prefix?: string): void {
  for (const [key, entry] of Array.from(getCache.entries())) {
    if (!prefix || key.startsWith(prefix)) {
      getCache.set(key, { at: 0, data: entry.data });
    }
  }
}

function emitCacheUpdate(path: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CACHE_UPDATED_EVENT, { detail: { path } }));
}

/** Subscribe to background refreshes so a page can re-render with fresh data. */
export function onApiCacheUpdate(handler: (path: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const path = (event as CustomEvent<{ path?: string }>).detail?.path || "";
    handler(path);
  };
  window.addEventListener(CACHE_UPDATED_EVENT, listener);
  return () => window.removeEventListener(CACHE_UPDATED_EVENT, listener);
}

async function fetchJson<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE}${path}`;
  const authHeaders = getAuthHeaders();
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...options?.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    await handleUnauthorized(res.status);
    throw new ApiResponseError(res.status, await parseErrorDetail(res, "Request failed"));
  }

  return res.json() as Promise<T>;
}

/**
 * A 401 means the session is gone; sign out once so guards take over instead of
 * every page offering a Retry that will fail the same way.
 */
async function handleUnauthorized(status: number): Promise<void> {
  if (status !== 401 || typeof window === "undefined") return;
  cachedAccessToken = null;
  invalidateApiCache();
  try {
    const { supabase } = await import("@/lib/supabase/client");
    await supabase.auth.signOut();
  } catch {
    // The guard still re-renders from the cleared token; signing out remotely is best effort.
  }
  window.dispatchEvent(new CustomEvent("mediamind:session-expired"));
}

/** Request whose response body is ignored, such as a 204 from DELETE or a read marker. */
async function fetchVoid(path: string, method: string): Promise<void> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...getAuthHeaders(),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    await handleUnauthorized(res.status);
    throw new ApiResponseError(res.status, await parseErrorDetail(res, "Request failed"));
  }
}

function revalidate<T>(path: string): Promise<T> {
  const pending = inflightGets.get(path);
  if (pending) return pending as Promise<T>;

  const generation = cacheGeneration;
  const request = fetchJson<T>(path)
    .then((data) => {
      if (generation !== cacheGeneration) {
        throw new DOMException("The active account changed", "AbortError");
      }
      getCache.set(path, { at: Date.now(), data });
      emitCacheUpdate(path);
      return data;
    })
    .finally(() => {
      if (inflightGets.get(path) === request) inflightGets.delete(path);
    });

  inflightGets.set(path, request);
  return request;
}

/**
 * GET with a short fresh window, stale-while-revalidate, and in-flight
 * de-duplication. Stale data is returned at once and refreshed in the
 * background; the update event lets the open page re-render with it.
 */
async function fetchJsonCached<T>(path: string): Promise<T> {
  const cached = getCache.get(path);
  if (cached) {
    const age = Date.now() - cached.at;
    if (age < GET_CACHE_TTL_MS) return cached.data as T;
    if (age < GET_CACHE_MAX_STALE_MS) {
      void revalidate<T>(path).catch(() => {});
      return cached.data as T;
    }
  }
  return revalidate<T>(path);
}

/**
 * Last known value for a read, for seamless first paint.
 *
 * Pages seed their initial state from here so a navigation renders its rows
 * immediately instead of mounting empty and re-rendering once the (already
 * cached) response resolves.
 */
export function peekCachedList<T>(pathPrefix: string): T | null {
  let newest: { at: number; data: unknown } | null = null;
  for (const [key, entry] of getCache.entries()) {
    if (!key.startsWith(pathPrefix)) continue;
    if (!newest || entry.at > newest.at) newest = entry;
  }
  return (newest?.data as T) ?? null;
}

export async function checkBackendHealth(): Promise<HealthStatus> {
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
    // A degraded system intentionally reports HTTP 503, but the body is a
    // valid health report. Parsing it lets the UI distinguish "degraded"
    // from "unreachable" instead of showing the assistant as offline.
    if (res.ok || res.status === 503) {
      return (await res.json()) as HealthStatus;
    }
  } catch {
    // Network/parse failure: fall through to the unreachable report.
  }

  return {
    status: "unreachable",
    version: "unknown",
    environment: "offline",
    database: "disconnected",
    storage: "disconnected",
  };
}

export async function getUserProfile(): Promise<UserProfile> {
  return fetchJson<UserProfile>("/api/v1/auth/me");
}

export async function getItemReview(itemId: string): Promise<ItemReview> {
  return fetchJson<ItemReview>(`/api/v1/library/${itemId}/review`);
}

export async function saveItemReview(
  itemId: string,
  payload: { rating: number | null; review: string }
): Promise<ItemReview> {
  return fetchJson<ItemReview>(`/api/v1/library/${itemId}/review`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function getAccountProfile(): Promise<AccountProfile> {
  return fetchJson<AccountProfile>("/api/v1/profile");
}

export async function updateAccountProfile(displayName: string): Promise<AccountProfile> {
  return fetchJson<AccountProfile>("/api/v1/profile", {
    method: "PATCH",
    body: JSON.stringify({ display_name: displayName }),
  });
}

export async function getLibraryItems(params?: {
  content_type?: string;
  subcategory?: string;
  consumption_status?: string;
  verification_status?: string;
  favorite?: boolean;
  archived?: boolean;
  tag?: string;
  collection?: string;
  search?: string;
  exclude_completed?: boolean;
  sort_by?: string;
  sort_order?: "asc" | "desc";
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}, options?: { fresh?: boolean }): Promise<LibraryItemListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.content_type) searchParams.set("content_type", params.content_type);
  if (params?.subcategory) searchParams.set("subcategory", params.subcategory);
  if (params?.consumption_status) searchParams.set("consumption_status", params.consumption_status);
  if (params?.verification_status) searchParams.set("verification_status", params.verification_status);
  if (typeof params?.favorite === "boolean") searchParams.set("favorite", String(params.favorite));
  if (typeof params?.archived === "boolean") searchParams.set("archived", String(params.archived));
  if (params?.tag) searchParams.set("tag", params.tag);
  if (params?.collection) searchParams.set("collection", params.collection);
  if (params?.search) searchParams.set("search", params.search);
  if (params?.exclude_completed) searchParams.set("exclude_status", "completed");
  if (params?.sort_by) searchParams.set("sort_by", params.sort_by);
  const order = params?.sort_order || params?.order;
  if (order) {
    searchParams.set("sort_order", order);
    searchParams.set("order", order);
  }
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.offset) searchParams.set("offset", params.offset.toString());

  const qs = searchParams.toString();
  const path = `/api/v1/library${qs ? `?${qs}` : ""}`;
  return options?.fresh ? revalidate<LibraryItemListResponse>(path) : fetchJsonCached<LibraryItemListResponse>(path);
}

/** Ask the server to fill in missing book covers / film posters. */
export async function refreshLibraryCovers(): Promise<{ updated: number; remaining: number }> {
  const result = await fetchJson<{ updated: number; remaining: number }>("/api/v1/library/covers", {
    method: "POST",
  });
  if (result.updated > 0) markApiCacheStale();
  return result;
}

export async function getLibraryStats(options?: { fresh?: boolean }): Promise<LibraryStats> {
  const read = options?.fresh ? revalidate : fetchJsonCached;
  return read<LibraryStats>("/api/v1/library/stats");
}

export async function verifyLibraryItem(itemId: string): Promise<LibraryItem> {
  const item = await fetchJson<LibraryItem>(`/api/v1/library/${itemId}/verify`, {
    method: "POST",
  });
  markApiCacheStale();
  return item;
}

export async function verifyAllLibraryItems(): Promise<{ verified_count: number }> {
  const result = await fetchJson<{ verified_count: number }>(`/api/v1/library/verify-all`, {
    method: "POST",
  });
  markApiCacheStale();
  return result;
}

export async function getSubcategories(contentType?: string): Promise<string[]> {
  const qs = contentType ? `?content_type=${encodeURIComponent(contentType)}` : "";
  return fetchJsonCached<string[]>(`/api/v1/library/subcategories${qs}`);
}

export async function acceptAllJobCandidates(jobId: string): Promise<LibraryItem[]> {
  const items = await fetchJson<LibraryItem[]>(`/api/v1/reviews/jobs/${jobId}/accept-all`, {
    method: "POST",
  });
  markApiCacheStale();
  return items;
}

export async function createLibraryItem(payload: Partial<LibraryItem>): Promise<LibraryItem> {
  const item = await fetchJson<LibraryItem>("/api/v1/library", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  invalidateApiCache();
  return item;
}

export async function getLibraryItemDetail(id: string): Promise<LibraryItemDetail> {
  return fetchJson<LibraryItemDetail>(`/api/v1/library/${encodeURIComponent(id)}`);
}

export async function updateLibraryItem(
  id: string,
  payload: Partial<LibraryItem>
): Promise<LibraryItem> {
  const item = await fetchJson<LibraryItem>(`/api/v1/library/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  markApiCacheStale();
  return item;
}

export async function deleteLibraryItem(id: string): Promise<void> {
  const authHeaders = getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/v1/library/${id}`, {
    method: "DELETE",
    headers: authHeaders,
  });
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res, "Failed to delete item"));
  }
  invalidateApiCache();
}

export async function retryProcessingJob(jobId: string): Promise<ProcessingJob> {
  const job = await fetchJson<ProcessingJob>(`/api/v1/jobs/${jobId}/retry`, {
    method: "POST",
  });
  markApiCacheStale();
  return job;
}

export async function getProcessingJobs(status?: string, options?: { fresh?: boolean }): Promise<ProcessingJob[]> {
  const qs = status ? `?status=${status}` : "";
  const read = options?.fresh ? revalidate : fetchJsonCached;
  return read<ProcessingJob[]>(`/api/v1/jobs${qs}`);
}

export async function getSourceAssets(params?: {
  search?: string;
  status?: string;
  sort?: "newest" | "oldest";
  limit?: number;
  offset?: number;
}): Promise<SourceAssetListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.search) searchParams.set("search", params.search);
  if (params?.status) searchParams.set("status", params.status);
  if (params?.sort) searchParams.set("sort", params.sort);
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.offset) searchParams.set("offset", params.offset.toString());
  const qs = searchParams.toString();
  return fetchJsonCached<SourceAssetListResponse>(`/api/v1/assets${qs ? `?${qs}` : ""}`);
}

export async function getSourceAssetDetail(assetId: string): Promise<SourceAssetDetail> {
  return fetchJson<SourceAssetDetail>(`/api/v1/assets/${assetId}`);
}

export const supportsDocumentCapture = Boolean(API_BASE);
export const supportsIntelligence = Boolean(API_BASE);
export const supportsNews = Boolean(API_BASE);
export const supportsAutomations = Boolean(API_BASE);

const NEWS_PATH = "/api/v1/news";

export function getNewsArticles(filters: NewsFilters, savedOnly: boolean, page: number, signal: AbortSignal) {
  const params = new URLSearchParams({ page: String(page), saved_only: String(savedOnly) });
  if (filters.q) params.set("q", filters.q);
  if (filters.topic) params.set("topic", filters.topic);
  if (filters.region) params.set("region", filters.region);
  return fetchJson<NewsArticlePage>(`${NEWS_PATH}/articles?${params}`, { signal });
}

export function refreshNewsSources() {
  return fetchJson<{ sources: NewsSourceStatus[] }>(`${NEWS_PATH}/refresh`, { method: "POST" });
}

export function setNewsArticleSaved(id: string, saved: boolean) {
  return fetchJson<NewsArticle>(`${NEWS_PATH}/articles/${encodeURIComponent(id)}/saved`, {
    method: "PUT",
    body: JSON.stringify({ saved }),
  });
}

export function getNewsBriefings(page: number, signal: AbortSignal) {
  return fetchJson<NewsBriefingPage>(`${NEWS_PATH}/briefings?page=${page}`, { signal });
}

export function createNewsBriefing(filters: NewsFilters) {
  const { q, topic, region } = filters;
  return fetchJson<NewsBriefing>(`${NEWS_PATH}/briefings`, {
    method: "POST",
    body: JSON.stringify({ q: q || undefined, topic: topic || undefined, region: region || undefined }),
  });
}

export function getNewsBriefing(id: string, signal: AbortSignal) {
  return fetchJson<NewsBriefing>(`${NEWS_PATH}/briefings/${encodeURIComponent(id)}`, { signal });
}

export function analyzeLibrary(payload: {
  mode: IntelligenceMode;
  question?: string;
  item_ids?: string[];
  use_gemini: boolean;
}): Promise<IntelligenceResponse> {
  return fetchJson<IntelligenceResponse>("/api/v1/intelligence/analyze", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

type CaptureResult = { item_id: string; source_asset_id: string; is_duplicate: boolean };

export async function importWebPage(url: string): Promise<CaptureResult> {
  const result = await fetchJson<CaptureResult>("/api/v1/capture/url", {
    method: "POST",
    body: JSON.stringify({ url }),
  });
  invalidateApiCache();
  return result;
}

export async function importDocument(file: File): Promise<CaptureResult> {
  const body = new FormData();
  body.set("file", file);
  const res = await fetch(`${API_BASE}/api/v1/capture/files`, { method: "POST", headers: getAuthHeaders(), body });
  if (!res.ok) throw new ApiResponseError(res.status, await parseErrorDetail(res, "Document import failed"));
  const result = await res.json() as CaptureResult;
  invalidateApiCache();
  return result;
}

export async function downloadOriginal(assetId: string, filename: string): Promise<void> {
  const id = encodeURIComponent(assetId);
  const path = API_BASE ? `${API_BASE}/api/v1/assets/${id}/file` : `/api/v1/assets/media/${id}`;
  const res = await fetch(path, { headers: getAuthHeaders(), cache: "no-store" });
  if (!res.ok) throw new ApiResponseError(res.status, "Couldn’t download this original.");
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function deleteSourceAsset(assetId: string): Promise<{ success: boolean; message: string }> {
  const result = await fetchJson<{ success: boolean; message: string }>(
    `/api/v1/assets/${assetId}`,
    { method: "DELETE" }
  );
  markApiCacheStale();
  return result;
}

export async function linkSourceToLibraryItem(
  itemId: string,
  assetId: string
): Promise<{ status: string; library_item_id: string; source_asset_id: string }> {
  const result = await fetchJson<{
    status: string;
    library_item_id: string;
    source_asset_id: string;
  }>(`/api/v1/library/${itemId}/sources/${assetId}`, { method: "POST" });
  markApiCacheStale();
  return result;
}

export async function unlinkSourceFromLibraryItem(
  itemId: string,
  assetId: string
): Promise<void> {
  const authHeaders = getAuthHeaders();
  const res = await fetch(`${API_BASE}/api/v1/library/${itemId}/sources/${assetId}`, {
    method: "DELETE",
    headers: authHeaders,
  });
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res, "Failed to unlink screenshot"));
  }
}

export interface UploadFileError {
  file_name: string;
  error: string;
}

interface BatchUploadResponse {
  assets: Array<{
    asset_id: string;
    file_name: string;
    job_id: string;
    status: string;
    is_duplicate?: boolean;
    library_item_id?: string | null;
  }>;
  total_count: number;
  errors?: UploadFileError[];
}

export class UploadRequestError extends Error {
  constructor(message: string, readonly fileErrors: UploadFileError[]) {
    super(message);
  }
}

export async function uploadScreenshotFiles(
  files: File[],
  options?: {
    idempotencyKey?: string;
    forceReupload?: boolean;
  }
): Promise<BatchUploadResponse> {
  // One request per file keeps every upload under the platform body limit, so a
  // large screenshot cannot fail the whole batch before the handler even runs.
  const query = options?.forceReupload ? "?force_reupload=true" : "";
  const assets: BatchUploadResponse["assets"] = [];
  const errors: UploadFileError[] = [];

  for (const [index, file] of files.entries()) {
    const formData = new FormData();
    formData.append("files", file);
    const headers: Record<string, string> = { ...getAuthHeaders() };
    if (options?.idempotencyKey) {
      headers["Idempotency-Key"] = files.length > 1 ? `${options.idempotencyKey}:${index}` : options.idempotencyKey;
    }

    try {
      const res = await fetch(`${API_BASE}/api/v1/assets/upload${query}`, {
        method: "POST",
        headers,
        body: formData,
      });
      if (!res.ok) {
        const body: Partial<BatchUploadResponse> | null = await res.clone().json().catch(() => null);
        const reported = Array.isArray(body?.errors) ? body.errors : [];
        errors.push(
          ...(reported.length > 0
            ? reported.map((entry) => ({ file_name: entry.file_name || file.name, error: entry.error }))
            : [{ file_name: file.name, error: await parseErrorDetail(res, "Upload failed") }])
        );
        if (res.status === 401 || res.status === 429 || res.status >= 500) {
          throw new UploadRequestError(await parseErrorDetail(res, "Upload failed"), errors);
        }
        continue;
      }
      const body = (await res.json()) as BatchUploadResponse;
      assets.push(...body.assets);
      if (Array.isArray(body.errors)) errors.push(...body.errors);
    } catch (error) {
      if (error instanceof UploadRequestError) throw error;
      errors.push({
        file_name: file.name,
        error: error instanceof Error ? error.message : "Upload failed",
      });
    }
  }

  invalidateApiCache();
  return { assets, total_count: assets.length, errors };
}

export async function getReviewCounts(): Promise<ReviewCounts> {
  return fetchJsonCached<ReviewCounts>("/api/v1/reviews/counts");
}

export async function listReviewCandidates(params?: {
  review_status?: string;
  content_type?: string;
  job_id?: string;
  source_asset_id?: string;
  limit?: number;
  offset?: number;
}): Promise<CandidateListResponse> {
  const searchParams = new URLSearchParams();
  if (params?.review_status) searchParams.set("review_status", params.review_status);
  if (params?.content_type) searchParams.set("content_type", params.content_type);
  if (params?.job_id) searchParams.set("job_id", params.job_id);
  if (params?.source_asset_id) searchParams.set("source_asset_id", params.source_asset_id);
  if (params?.limit) searchParams.set("limit", params.limit.toString());
  if (params?.offset) searchParams.set("offset", params.offset.toString());
  const qs = searchParams.toString();
  return fetchJson<CandidateListResponse>(`/api/v1/reviews/candidates${qs ? `?${qs}` : ""}`);
}

export async function getReviewCandidate(id: string): Promise<IdentificationCandidate> {
  return fetchJson<IdentificationCandidate>(`/api/v1/reviews/candidates/${id}`);
}

export async function updateReviewCandidate(
  id: string,
  payload: CandidateUpdateRequest
): Promise<IdentificationCandidate> {
  const candidate = await fetchJson<IdentificationCandidate>(
    `/api/v1/reviews/candidates/${id}`,
    { method: "PATCH", body: JSON.stringify(payload) }
  );
  markApiCacheStale();
  return candidate;
}

export async function acceptReviewCandidate(
  id: string,
  payload: ReviewAcceptRequest
): Promise<LibraryItem> {
  const item = await fetchJson<LibraryItem>(`/api/v1/reviews/candidates/${id}/accept`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  markApiCacheStale();
  return item;
}

export async function rejectReviewCandidate(
  id: string
): Promise<{ success: boolean; candidate_id: string; review_status: string }> {
  const result = await fetchJson<{ success: boolean; candidate_id: string; review_status: string }>(
    `/api/v1/reviews/candidates/${id}/reject`,
    { method: "POST" }
  );
  markApiCacheStale();
  return result;
}

export async function askLibrary(request: RAGQueryRequest): Promise<RAGQueryResponse> {
  return fetchJson<RAGQueryResponse>("/api/v1/rag/ask", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

const AUTOMATIONS_PATH = "/api/v1/automations";
const NOTIFICATIONS_PATH = "/api/v1/notifications";
const SETTINGS_PATH = "/api/v1/settings";

export function getAutomationRules(page: number, signal?: AbortSignal) {
  return fetchJson<AutomationRulePage>(`${AUTOMATIONS_PATH}/rules?page=${page}`, signal ? { signal } : undefined);
}

export function createAutomationRule(payload: AutomationRuleCreate) {
  return fetchJson<AutomationRule>(`${AUTOMATIONS_PATH}/rules`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateAutomationRule(id: string, payload: AutomationRuleUpdate) {
  return fetchJson<AutomationRule>(`${AUTOMATIONS_PATH}/rules/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteAutomationRule(id: string) {
  return fetchVoid(`${AUTOMATIONS_PATH}/rules/${encodeURIComponent(id)}`, "DELETE");
}

export function getAutomationRuns(id: string, page: number, signal?: AbortSignal) {
  return fetchJson<AutomationRunPage>(
    `${AUTOMATIONS_PATH}/rules/${encodeURIComponent(id)}/runs?page=${page}`,
    signal ? { signal } : undefined
  );
}

export function getNotifications(page: number, signal?: AbortSignal) {
  return fetchJson<NotificationPage>(`${NOTIFICATIONS_PATH}?page=${page}`, signal ? { signal } : undefined);
}

export function markNotificationRead(id: string) {
  return fetchVoid(`${NOTIFICATIONS_PATH}/${encodeURIComponent(id)}/read`, "POST");
}

export function markAllNotificationsRead() {
  return fetchVoid(`${NOTIFICATIONS_PATH}/read-all`, "POST");
}

export function clearNotifications() {
  return fetchJson<{ deleted: number }>(NOTIFICATIONS_PATH, { method: "DELETE" });
}

export function getSettings(signal?: AbortSignal) {
  return fetchJson<SettingsResponse>(SETTINGS_PATH, signal ? { signal } : undefined);
}

export function updateSettings(preferences: SettingsPreferences) {
  return fetchJson<SettingsResponse>(SETTINGS_PATH, {
    method: "PUT",
    body: JSON.stringify({ preferences }),
  });
}

export function deleteAllNewsBriefings() {
  return fetchJson<{ deleted: number }>(`${NEWS_PATH}/briefings`, { method: "DELETE" });
}

export function clearCachedNewsArticles(includeSaved: boolean) {
  return fetchJson<{ deleted: number }>(`${NEWS_PATH}/articles?include_saved=${includeSaved}`, {
    method: "DELETE",
  });
}
