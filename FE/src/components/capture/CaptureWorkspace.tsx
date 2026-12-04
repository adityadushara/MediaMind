"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ScanLine, Text } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { QuickUploadModal } from "@/components/dashboard/QuickUploadModal";
import { CaptureImports } from "./CaptureImports";
import { createLibraryItem, supportsDocumentCapture } from "@/lib/api";
import { textCaptureMaxBody, textCaptureMaxTitle, textCaptureSubcategory } from "@/lib/textCapture";

export function CaptureWorkspace() {
  const router = useRouter();
  const formId = useId();
  const [upload, setUpload] = useState(false);
  const [uploadFinished, setUploadFinished] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");

  async function saveText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!title.trim() || !text.trim()) {
      setFailure("Enter a title and some text before saving.");
      return;
    }
    setSaving(true);
    setFailure("");
    try {
      const item = await createLibraryItem({
        title: title.trim(),
        content_type: "other",
        subcategory: textCaptureSubcategory,
        overview: text,
      });
      router.push(`/library/${encodeURIComponent(item.id)}`);
    } catch {
      setFailure("Couldn’t save this note. Your text is still here; try again.");
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-stone-900">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-5 sm:px-6 sm:py-7">
          <section className="mm-page-intro">
            <div className="min-w-0">
              <p className="mm-eyebrow">New entry</p>
              <h1 className="mm-page-title">Capture</h1>
              <p className="mt-2 max-w-lg text-[13.5px] leading-relaxed text-stone-600">
                Add screenshots for identification, or keep a private note that never leaves your library.
              </p>
            </div>
          </section>

          <section aria-labelledby="capture-screenshot" className="mm-surface flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]">
                <ScanLine aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h2 id="capture-screenshot" className="mm-section-title">Screenshots</h2>
                <p className="mm-caption mt-0.5 max-w-md">
                  Upload one or more images. Every original is kept, and the result is reported per file.
                </p>
              </div>
            </div>
            <button type="button" className="mm-primary" onClick={() => { setUploadFinished(false); setUpload(true); }}>
              Add screenshots
            </button>
            {uploadFinished && (
              <div className="basis-full rounded-lg bg-[var(--primary-soft)] px-3 py-2 text-[12.5px] text-[var(--primary-hover)]">
                <p role="status">Screenshot capture finished.</p>
                <Link href="/dashboard" className="font-semibold underline">Check processing on the dashboard</Link>
              </div>
            )}
          </section>

          <section aria-labelledby="capture-text" className="mm-surface p-5">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]">
                <Text aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h2 id="capture-text" className="mm-section-title">Text note</h2>
                <p className="mm-caption mt-0.5">A private note, saved as-is without AI processing.</p>
              </div>
            </div>
            <form onSubmit={saveText} className="mt-4 space-y-3">
              <div>
                <label htmlFor={`${formId}-title`} className="mm-label">Title</label>
                <input id={`${formId}-title`} className="mm-field" required maxLength={textCaptureMaxTitle} value={title} onChange={(event) => setTitle(event.target.value)} />
              </div>
              <div>
                <label htmlFor={`${formId}-note`} className="mm-label">Note</label>
                <textarea id={`${formId}-note`} className="mm-field" required rows={6} maxLength={textCaptureMaxBody} value={text} onChange={(event) => setText(event.target.value)} />
              </div>
              {failure && <p role="alert" className="text-[12.5px] font-medium text-rose-600">{failure}</p>}
              <div className="flex justify-end">
                <button type="submit" className="mm-primary" disabled={saving}>{saving ? "Saving…" : "Save note"}</button>
              </div>
            </form>
          </section>

          {supportsDocumentCapture ? <CaptureImports /> : (
            <p className="text-[11.5px] text-stone-400">Public URL and document import require the FastAPI runtime.</p>
          )}
        </main>
      </div>
      <QuickUploadModal isOpen={upload} onClose={() => setUpload(false)} onUploadSuccess={() => setUploadFinished(true)} />
    </div>
  );
}
