/**
 * Keyless cover resolution for saved items.
 *
 * The processing worker stores a provider cover when it finds one, but items
 * without a provider match keep the uploaded screenshot as their cover. This
 * resolver looks the title up on OpenLibrary (books), Google Books (fallback)
 * and Wikipedia (films and series), all of which answer without an API key, so
 * a library card can always show the work's own artwork.
 */

const TIMEOUT_MS = 6000;

async function getJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "MediaMind/1.0 (personal library)" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function youtubeId(directUrl: string | null | undefined): string | null {
  if (!directUrl) return null;
  try {
    const url = new URL(directUrl);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(url.hostname)) return null;
    if (url.hostname.endsWith("youtu.be")) {
      const id = url.pathname.replace("/", "");
      return /^[A-Za-z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    const id = url.searchParams.get("v") || url.pathname.split("/").filter(Boolean).pop() || "";
    return /^[A-Za-z0-9_-]{6,15}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

async function bookCover(title: string, creator: string | null): Promise<string | null> {
  const author = creator?.split(",")[0]?.trim() ?? "";
  const params = new URLSearchParams({ title, limit: "5", fields: "cover_i,title,author_name" });
  if (author) params.set("author", author);
  const openLibrary = await getJson<{ docs?: Array<{ cover_i?: number }> }>(
    `https://openlibrary.org/search.json?${params.toString()}`
  );
  const coverId = openLibrary?.docs?.find((doc) => doc.cover_i)?.cover_i;
  if (coverId) return `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`;

  const query = [title, author].filter(Boolean).join(" ");
  const google = await getJson<{ items?: Array<{ volumeInfo?: { imageLinks?: { thumbnail?: string } } }> }>(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=3`
  );
  const thumbnail = google?.items?.find((item) => item.volumeInfo?.imageLinks?.thumbnail)
    ?.volumeInfo?.imageLinks?.thumbnail;
  return thumbnail
    ? thumbnail.replace("http://", "https://").replace("&edge=curl", "")
    : null;
}

/** Some film articles carry no lead image in the summary API; Wikidata usually still has one. */
async function wikidataImage(entityId: string): Promise<string | null> {
  const entity = await getJson<{
    entities?: Record<string, { claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: unknown } } }>> }>;
  }>(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(entityId)}&props=claims&format=json&origin=*`);
  const record = entity?.entities?.[entityId];
  const fileName = record?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  if (typeof fileName !== "string" || !fileName.trim()) return null;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(fileName.trim())}?width=600`;
}

async function wikipediaCover(title: string, year: number | null, isSeries: boolean): Promise<string | null> {
  const candidates = [
    isSeries ? null : year ? `${title} (${year} film)` : null,
    isSeries ? `${title} (TV series)` : `${title} (film)`,
    title,
  ].filter((value): value is string => Boolean(value));

  for (const candidate of candidates) {
    const summary = await getJson<{
      type?: string;
      title?: string;
      description?: string;
      extract?: string;
      wikibase_item?: string;
      originalimage?: { source?: string };
      thumbnail?: { source?: string };
    }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate.replace(/ /g, "_"))}`);

    if (!summary || summary.type === "disambiguation") continue;
    const context = `${summary.description ?? ""} ${summary.extract ?? ""}`.toLowerCase();
    const looksRight = isSeries
      ? /television series|tv series|web series/.test(context)
      : /film|movie|documentary/.test(context);
    if (!looksRight) continue;
    const image = summary.originalimage?.source ?? summary.thumbnail?.source;
    if (image) return image;
    if (summary.wikibase_item) {
      const fromWikidata = await wikidataImage(summary.wikibase_item);
      if (fromWikidata) return fromWikidata;
    }
  }
  return null;
}

export interface CoverLookup {
  title: string;
  creator: string | null;
  contentType: string;
  directUrl: string | null;
  releaseYear: number | null;
}

export async function resolveCover(item: CoverLookup): Promise<string | null> {
  const title = item.title.trim();
  if (!title) return null;

  const video = youtubeId(item.directUrl);
  if (video) return `https://i.ytimg.com/vi/${video}/hqdefault.jpg`;

  if (item.contentType === "book" || item.contentType === "article" || item.contentType === "newsletter") {
    const book = await bookCover(title, item.creator);
    if (book) return book;
  }

  if (["movie", "tv", "documentary"].includes(item.contentType)) {
    return wikipediaCover(title, item.releaseYear, item.contentType === "tv");
  }

  return null;
}

/** A stored screenshot used as a cover; these should be upgraded when possible. */
export function isUploadedScreenshotCover(url: string | null | undefined): boolean {
  if (!url) return true;
  return url.startsWith("/api/v1/assets/media/") || url.startsWith("data:");
}
