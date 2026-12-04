"use client";

import { useEffect, useState } from "react";
import { ensureAccessToken, resolveMediaUrl } from "@/lib/api";

/**
 * Resolves a private media URL once the session token is available, so a
 * screenshot request cannot race sign-in and leave an empty frame behind.
 */
export function useMediaSrc(url: string | null | undefined): string {
  const [state, setState] = useState(() => ({ url, src: resolveMediaUrl(url) }));

  // A different source (new row, new selection) resets immediately during
  // render rather than waiting for an effect round trip.
  if (state.url !== url) {
    setState({ url, src: resolveMediaUrl(url) });
  }

  useEffect(() => {
    if (!url || url.startsWith("data:") || url.startsWith("blob:") || /^https?:/i.test(url)) return;
    let alive = true;
    void ensureAccessToken().then(() => {
      if (!alive) return;
      const withToken = resolveMediaUrl(url);
      setState((previous) =>
        previous.url === url && previous.src !== withToken ? { url, src: withToken } : previous
      );
    });
    return () => {
      alive = false;
    };
  }, [url]);

  return state.src;
}
