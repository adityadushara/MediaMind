"use client";

import { useState } from "react";

import Link from "next/link";
import { ImageOff, ZoomIn } from "lucide-react";
import { ImageViewerModal } from "@/components/ui/ImageViewerModal";
import { useMediaSrc } from "@/lib/useMediaSrc";
import { canPreviewSource } from "@/lib/sourceMedia";
import type { LibraryItemDetail, LinkedSourceAsset } from "@/types";
import { OriginalDownload } from "./OriginalDownload";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function formatItemDate(value: string): string {
  const timestamp = new Date(/(?:Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}Z`);
  return Number.isNaN(timestamp.getTime()) ? "Not recorded" : dateFormat.format(timestamp);
}

function OriginalPreview({ source, eager, onInspect }: { source: LinkedSourceAsset; eager: boolean; onInspect: () => void }) {
  const [failed, setFailed] = useState(false);
  const url = useMediaSrc(source.signed_url);
  if (!url || failed) {
    return <p className="flex items-center gap-2 rounded-lg bg-stone-100 p-3 text-sm text-stone-600"><ImageOff aria-hidden="true" className="size-4" /> Preview unavailable. The saved record is still linked.</p>;
  }
  return (
    <button type="button" onClick={onInspect} className="group relative block w-full overflow-hidden rounded-lg border border-stone-200 bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]" aria-label={`Inspect original ${source.file_name}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} width={source.image_width || 1280} height={source.image_height || 720} alt={source.file_name} loading={eager ? "eager" : "lazy"} referrerPolicy="no-referrer" onError={() => setFailed(true)} className="mx-auto h-auto max-h-64 w-full object-contain" />
      <span className="absolute right-2 bottom-2 grid size-9 place-items-center rounded-lg border border-stone-200 bg-white text-stone-800 shadow-sm"><ZoomIn aria-hidden="true" className="size-4" /></span>
    </button>
  );
}

export function ItemEvidence({ item }: { item: LibraryItemDetail }) {
  const [original, setOriginal] = useState<LinkedSourceAsset | null>(null);
  const sources = item.sources ?? [];
  const hasOtherOriginals = sources.some((source) => !canPreviewSource(source.mime_type));
  const runs = item.processing_history ?? [];
  const sourceNames = new Map(sources.map((source) => [source.id, source.file_name]));

  return (
    <>
      <section aria-labelledby="item-evidence-heading" className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="item-evidence-heading" className="font-semibold">{hasOtherOriginals ? "Original sources" : "Original screenshots"}</h2>
          <Link href={`/library?inspect=${encodeURIComponent(item.id)}`} className="inline-flex min-h-11 items-center rounded-md px-2 text-sm font-semibold text-[var(--primary-hover)] hover:bg-[var(--primary-soft)] focus-visible:outline-2 focus-visible:outline-[var(--primary)]">{hasOtherOriginals ? "Manage linked sources" : "Manage linked screenshots"}</Link>
        </div>
        {sources.length === 0 ? (
          <p className="rounded-lg bg-stone-50 p-3 text-sm text-stone-600">No original screenshots are linked to this item.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {sources.map((source, index) => (
              <li key={source.id} className="min-w-0 space-y-2 rounded-xl border border-stone-200 p-3">
                {canPreviewSource(source.mime_type)
                  ? <OriginalPreview key={source.signed_url} source={source} eager={index === 0} onInspect={() => setOriginal(source)} />
                  : <OriginalDownload id={source.id} filename={source.file_name} />}
                <p className="wrap-anywhere text-sm font-medium">{source.file_name}</p>
                <p className="text-xs text-stone-600">
                  {source.image_width && source.image_height ? `${source.image_width} × ${source.image_height} · ` : ""}
                  Saved {formatItemDate(source.created_at)}
                </p>
                {source.sha256_hash && <p className="break-all text-xs text-stone-600">SHA-256: <code>{source.sha256_hash}</code></p>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <details className="group rounded-xl border border-stone-200 bg-white p-5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold">
          <span>Processing history</span>
          <span className="text-xs font-medium text-stone-500 group-open:hidden">Show</span>
          <span className="hidden text-xs font-medium text-stone-500 group-open:inline">Hide</span>
        </summary>
        {runs.length === 0 ? (
          <p className="mt-2 text-sm text-stone-600">No processing runs have been recorded for the linked sources.</p>
        ) : (
          <>
            <p className="mt-1 text-xs text-stone-600">Showing up to 30 recent runs for the linked screenshots.</p>
            <ul className="mt-2 divide-y divide-stone-200">
              {runs.map((run) => (
                <li key={run.id} className="min-w-0 py-3 text-sm">
                  <p className="font-medium capitalize">{run.status.replaceAll("_", " ")}</p>
                  <p className="wrap-anywhere text-xs text-stone-600">
                    {[sourceNames.get(run.source_asset_id), formatItemDate(run.created_at), run.ai_model_name, run.prompt_version && `Prompt ${run.prompt_version}`].filter(Boolean).join(" · ")}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </details>
      <ImageViewerModal isOpen={original !== null} onClose={() => setOriginal(null)} imageUrl={original?.signed_url} title={original?.file_name} altText={original?.file_name} />
    </>
  );
}
