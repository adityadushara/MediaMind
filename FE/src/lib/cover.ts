import { resolveMediaUrl } from "@/lib/api";

const REMOTE = /^https?:\/\//i;

/**
 * Cover artwork from third-party catalogues is loaded through our own origin so
 * hotlink blocks (Wikimedia 403s) and per-provider caching quirks cannot leave
 * a card blank. Our own stored media keeps its signed proxy URL.
 */
export function coverSrc(url: string | null | undefined): string {
  const trimmed = url?.trim();
  if (!trimmed) return "";
  if (REMOTE.test(trimmed)) {
    return `/api/v1/library/cover?u=${encodeURIComponent(trimmed)}`;
  }
  return resolveMediaUrl(trimmed);
}
