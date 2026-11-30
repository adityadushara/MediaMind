"use client";

import React, { useState, useRef, useEffect, useCallback, useId } from "react";
import { UploadCloud, X, CheckCircle2, AlertCircle, FileText, Loader2, ClipboardPaste } from "lucide-react";
import { uploadScreenshotFiles, UploadRequestError, type UploadFileError } from "@/lib/api";
import { ModalShell } from "@/components/ui/ConfirmModal";

// Must match the upload route's actual limits, otherwise the client lets through
// files the server is guaranteed to reject.
const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
  "image/gif",
  "image/bmp",
];
const ACCEPT_ATTRIBUTE = ACCEPTED_IMAGE_TYPES.join(",");

function describeRejection(file: File): string | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
    return `${file.name}: unsupported format (use PNG, JPG, WebP, AVIF, HEIC, GIF or BMP)`;
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `${file.name}: larger than 15 MB`;
  }
  return null;
}

interface QuickUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess: () => void;
}

export function QuickUploadModal({ isOpen, onClose, onUploadSuccess }: QuickUploadModalProps) {
  const titleId = useId();
  const fileHintId = useId();
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<Awaited<ReturnType<typeof uploadScreenshotFiles>>["assets"]>([]);
  const [fileErrors, setFileErrors] = useState<UploadFileError[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasAcceptedUploads = useRef(false);
  const duplicateCount = uploaded.filter((asset) => asset.is_duplicate).length;
  const newCount = uploaded.length - duplicateCount;

  // Validate locally so oversized/unsupported files produce an immediate,
  // specific message instead of an opaque server error after uploading.
  const addFiles = useCallback((incoming: File[]) => {
    if (isUploading || incoming.length === 0) return;
    const rejections: string[] = [];
    const accepted: File[] = [];
    for (const file of incoming) {
      const problem = describeRejection(file);
      if (problem) rejections.push(problem);
      else accepted.push(file);
    }

    setSelectedFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
      const merged = [...prev];
      for (const file of accepted) {
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(file);
        }
      }
      return merged;
    });
    setError(rejections.length > 0 ? rejections.join(" · ") : null);
  }, [isUploading]);

  // Screenshots are usually pasted, not dragged. Listen while the modal is open
  // so Ctrl+V from the clipboard adds an image directly.
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || []).filter((file) =>
        file.type.startsWith("image/")
      );
      if (files.length === 0) return;
      event.preventDefault();
      addFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [isOpen, addFiles]);

  // Start each session clean so a closed modal never reopens showing the
  // previous selection or a stale success/error banner.
  const closeAndReset = useCallback(() => {
    if (isUploading) return;
    setSelectedFiles([]);
    setError(null);
    setUploaded([]);
    setFileErrors([]);
    const shouldNotify = hasAcceptedUploads.current;
    hasAcceptedUploads.current = false;
    onClose();
    if (shouldNotify) onUploadSuccess();
  }, [isUploading, onClose, onUploadSuccess]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
      // Allow re-selecting the same file after removing it.
      e.target.value = "";
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleSubmit = async () => {
    if (selectedFiles.length === 0) return;
    setIsUploading(true);
    setError(null);
    setUploaded([]);
    setFileErrors([]);

    try {
      const res = await uploadScreenshotFiles(selectedFiles);
      setUploaded(res.assets);
      setFileErrors(res.errors ?? []);
      setSelectedFiles([]);
      if (res.assets.length > 0) hasAcceptedUploads.current = true;
    } catch (err: unknown) {
      if (err instanceof UploadRequestError && err.fileErrors.length > 0) {
        setFileErrors(err.fileErrors);
      } else {
        setError(err instanceof Error ? err.message : "Upload failed");
      }
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <ModalShell labelledBy={titleId} className="max-w-lg" onClose={closeAndReset}>
      <div className="space-y-5 p-5 sm:p-7">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-3">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-xl font-semibold leading-tight tracking-tight text-stone-900">Add Screenshot to Library</h2>
              <p className="mt-1 text-sm text-stone-600">
                Upload one screenshot or a batch for review.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeAndReset}
            disabled={isUploading}
            aria-label="Close upload modal"
            className="grid size-10 shrink-0 place-items-center rounded-xl text-stone-600 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          className="flex flex-col items-center rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-3 pb-4 text-center sm:px-6"
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            disabled={isUploading}
            accept={ACCEPT_ATTRIBUTE}
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={isUploading}
            data-initial-focus
            aria-describedby={fileHintId}
            onClick={() => fileInputRef.current?.click()}
            className="my-2 flex w-full flex-col items-center gap-2 rounded-xl px-3 py-4 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
          >
            <UploadCloud className="size-6" aria-hidden="true" />
            Choose screenshots
          </button>
          <p id={fileHintId} className="flex items-start justify-center gap-1.5 text-xs leading-relaxed text-stone-600">
            <ClipboardPaste className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Drop files or paste with Ctrl/Cmd+V. PNG, JPG, WebP, AVIF, HEIC, GIF or BMP; max 15 MB each.
          </p>
        </div>

        {/* Selected files preview */}
        {selectedFiles.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-stone-500">
              Selected ({selectedFiles.length}):
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
              {selectedFiles.map((f, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs"
                >
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                    <span className="font-semibold text-stone-800 truncate">{f.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    <span className="text-[11px] text-stone-500 font-mono">
                      {(f.size / 1024).toFixed(0)} KB
                    </span>
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() =>
                        setSelectedFiles((prev) => prev.filter((_, idx) => idx !== i))
                      }
                      aria-label={`Remove ${f.name}`}
                      className="grid size-9 place-items-center rounded-lg text-stone-600 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error Notification */}
        {error && (
          <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span className="break-words">{error}</span>
          </div>
        )}

        {fileErrors.length > 0 && (
          <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs">
            <p className="font-bold">{fileErrors.length} screenshot{fileErrors.length === 1 ? "" : "s"} couldn’t be uploaded.</p>
            <ul className="mt-1 max-h-24 overflow-y-auto space-y-1">
              {fileErrors.map(({ file_name, error }, index) => (
                <li key={index} className="break-words">{file_name}: {error}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Success Notification */}
        {uploaded.length > 0 && (
          <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs">
            <p className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {newCount === 0
                ? `${duplicateCount} duplicate screenshot${duplicateCount === 1 ? "" : "s"} already in your vault.`
                : `Queued ${newCount} screenshot${newCount === 1 ? "" : "s"} for AI analysis.`}
            </p>
            <ul className="mt-1 max-h-24 overflow-y-auto space-y-1">
              {uploaded.map(({ file_name, is_duplicate }, index) => (
                <li key={index} className="break-words">{file_name}: {is_duplicate ? "Already uploaded" : "Queued"}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-stone-100 pt-4">
          <button
            type="button"
            onClick={closeAndReset}
            disabled={isUploading}
            className="min-h-11 rounded-xl border border-stone-200 px-4 text-sm font-semibold text-stone-700 transition-colors hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-50"
          >
            {uploaded.length > 0 || fileErrors.length > 0 ? "Done" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={selectedFiles.length === 0 || isUploading}
            className="flex min-h-11 items-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-50"
          >
            {isUploading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <span>Start AI Extraction</span>
            )}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
