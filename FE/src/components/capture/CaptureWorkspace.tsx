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

const primary = "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#5344dc] px-4 text-sm font-semibold text-white hover:bg-[#4435be] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc] disabled:opacity-60";
const field = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-[#5344dc]";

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
    <div className="flex min-h-dvh bg-[#f6f7fb] text-[#181b31]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-5xl space-y-5 px-4 py-5 sm:p-8">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Capture</h1>
            <p className="mt-2 max-w-xl text-sm text-stone-600">Add screenshots for identification, or save a private text note without sending it for AI processing.</p>
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <section aria-labelledby="capture-screenshot" className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
              <ScanLine aria-hidden="true" className="size-6 text-[#5344dc]" />
              <h2 id="capture-screenshot" className="text-lg font-semibold">Screenshots</h2>
              <p className="text-sm text-stone-600">Upload one or more images. Each original is kept and the result is reported per file.</p>
              <button type="button" className={primary} onClick={() => { setUploadFinished(false); setUpload(true); }}>Add screenshots</button>
              {uploadFinished && (
                <div className="space-y-1 rounded-lg bg-[#f5f3ff] p-3 text-sm">
                  <p role="status">Screenshot capture finished.</p>
                  <Link href="/dashboard" className="font-semibold text-[#4939bd] underline">Check processing on the dashboard</Link>
                </div>
              )}
            </section>
            <section aria-labelledby="capture-text" className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
              <Text aria-hidden="true" className="size-6 text-[#5344dc]" />
              <h2 id="capture-text" className="text-lg font-semibold">Text note</h2>
              <form onSubmit={saveText} className="space-y-3">
                <div className="grid gap-1">
                  <label htmlFor={`${formId}-title`} className="text-sm font-medium">Title</label>
                  <input id={`${formId}-title`} className={field} required maxLength={textCaptureMaxTitle} value={title} onChange={(event) => setTitle(event.target.value)} />
                </div>
                <div className="grid gap-1">
                  <label htmlFor={`${formId}-note`} className="text-sm font-medium">Note</label>
                  <textarea id={`${formId}-note`} className={field} required rows={7} maxLength={textCaptureMaxBody} value={text} onChange={(event) => setText(event.target.value)} />
                </div>
                {failure && <p role="alert" className="text-sm text-rose-700">{failure}</p>}
                <button type="submit" className={primary} disabled={saving}>{saving ? "Saving…" : "Save note"}</button>
              </form>
            </section>
          </div>
          {supportsDocumentCapture ? <CaptureImports /> : (
            <p className="text-sm text-stone-600">Public URL and document import require the FastAPI runtime.</p>
          )}
        </main>
      </div>
      <QuickUploadModal isOpen={upload} onClose={() => setUpload(false)} onUploadSuccess={() => setUploadFinished(true)} />
    </div>
  );
}
