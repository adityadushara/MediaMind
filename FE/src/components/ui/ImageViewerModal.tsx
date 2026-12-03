"use client";

import React, { useId, useState } from "react";
import { X, ZoomIn, ZoomOut, RotateCcw, ExternalLink, ImageOff } from "lucide-react";
import { resolveMediaUrl } from "@/lib/api";
import { ModalShell } from "@/components/ui/ConfirmModal";

interface ImageViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl?: string | null;
  fallbackUrl?: string | null;
  altText?: string;
  title?: string;
  subtitle?: string;
}

export function ImageViewerModal({
  isOpen,
  onClose,
  imageUrl,
  fallbackUrl,
  altText = "Screenshot Preview",
  title = "Screenshot Inspection",
  subtitle,
}: ImageViewerModalProps) {
  const titleId = useId();
  const [zoom, setZoom] = useState(1);
  const [hasError, setHasError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [triedFallback, setTriedFallback] = useState(false);
  const [prevImageUrl, setPrevImageUrl] = useState(imageUrl);
  const [prevFallbackUrl, setPrevFallbackUrl] = useState(fallbackUrl);

  if (imageUrl !== prevImageUrl || fallbackUrl !== prevFallbackUrl) {
    setPrevImageUrl(imageUrl);
    setPrevFallbackUrl(fallbackUrl);
    setZoom(1);
    setHasError(false);
    setIsLoading(true);
    setTriedFallback(false);
  }

  const activeUrl = triedFallback && fallbackUrl ? fallbackUrl : imageUrl || fallbackUrl;
  if (!isOpen || !activeUrl) return null;

  const resolvedSrc = resolveMediaUrl(activeUrl);

  const handleImageError = () => {
    setIsLoading(false);
    if (fallbackUrl && fallbackUrl !== activeUrl) {
      setTriedFallback(true);
      setIsLoading(true);
    } else {
      setHasError(true);
    }
  };

  const handleZoomIn = () => setZoom((z) => Math.min(z + 0.25, 3));
  const handleZoomOut = () => setZoom((z) => Math.max(z - 0.25, 0.5));
  const handleResetZoom = () => setZoom(1);
  const toolClass = "grid size-10 shrink-0 place-items-center rounded-lg text-stone-700 transition-colors hover:bg-amber-50 hover:text-amber-800 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-40";

  return (
    <ModalShell
      labelledBy={titleId}
      className="max-w-5xl"
      onClose={onClose}
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[calc(100dvh-3rem)]">
        {/* Header Toolbar */}
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 border-b border-stone-200 p-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold leading-tight tracking-tight text-stone-900">{title}</h2>
            <p className="mt-1 text-xs text-stone-600">
              {subtitle ?? "Inspect the original screenshot."}
            </p>
          </div>

          <div className="col-span-2 col-start-1 row-start-2 flex flex-wrap items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
            {/* Zoom Controls */}
            <div className="flex items-center rounded-xl border border-stone-200 bg-white p-0.5">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= 0.5}
                aria-label="Zoom out"
                className={toolClass}
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span aria-live="polite" className="min-w-10 select-none text-center text-xs font-semibold tabular-nums text-stone-700">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= 3}
                aria-label="Zoom in"
                className={toolClass}
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleResetZoom}
                aria-label="Reset zoom"
                className={toolClass}
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Open Raw in New Tab */}
            <a
              href={resolvedSrc}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 transition-colors hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-amber-600"
            >
              <span>Open original</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

          </div>

          <button
            type="button"
            onClick={onClose}
            data-initial-focus
            className={`col-start-2 row-start-1 sm:col-start-3 ${toolClass}`}
            aria-label="Close viewer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Image Display Canvas */}
        <div className="min-h-0 flex-1 overflow-auto bg-stone-100 p-3 sm:p-4" tabIndex={0} role="region" aria-label="Screenshot canvas">
          {hasError ? (
            <div role="alert" className="mx-auto max-w-sm space-y-3 p-5 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
                <ImageOff className="h-6 w-6" />
              </div>
              <h4 className="text-sm font-bold text-stone-900">
                Image could not be loaded
              </h4>
              <p className="text-xs text-stone-500">
                The requested asset file might not exist in local storage or the backend is offline.
              </p>
              <div className="pt-2 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setHasError(false);
                    setTriedFallback(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  Retry Loading
                </button>
                <a
                  href={resolvedSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-semibold text-amber-700 hover:underline"
                >
                  Inspect asset link
                </a>
              </div>
            </div>
          ) : (
            <div
              className="grid min-w-full justify-items-center [container-type:inline-size]"
            >
              <div className="relative grid min-h-[18rem] w-full place-items-center">
                {isLoading && (
                  <p role="status" className="absolute inset-0 grid place-items-center gap-2 text-sm text-stone-600">
                    <span className="flex items-center gap-2">
                      <span className="size-4 animate-spin rounded-full border-2 border-stone-300 border-t-amber-600" aria-hidden="true" />
                      Loading original…
                    </span>
                  </p>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={resolvedSrc}
                  alt={altText}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  decoding="async"
                  onLoad={() => setIsLoading(false)}
                  onError={handleImageError}
                  className={`h-auto w-auto max-h-[min(66dvh,45rem)] max-w-[100cqw] justify-self-start rounded-xl border border-stone-200 bg-white shadow-sm ${isLoading ? "opacity-0" : "opacity-100"} transition-opacity`}
                  style={{ zoom, marginInline: "auto" }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
