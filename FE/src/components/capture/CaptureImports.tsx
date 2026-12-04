"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileText, Globe } from "lucide-react";
import { ApiResponseError, importDocument, importWebPage } from "@/lib/api";

const control = "inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:opacity-60";
const field = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 focus-visible:outline-2 focus-visible:outline-[var(--primary)]";

export function CaptureImports() {
  const router = useRouter();
  const id = useId();
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<"file" | "url" | null>(null);
  const [error, setError] = useState<{ kind: "file" | "url"; detail: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>, kind: "file" | "url") {
    event.preventDefault();
    if (pending || (kind === "file" && !file)) return;
    setError(null);
    setPending(kind);
    try {
      const result = kind === "url" ? await importWebPage(url.trim()) : await importDocument(file!);
      router.push(`/library/${encodeURIComponent(result.item_id)}`);
    } catch (err) {
      setError({ kind, detail: err instanceof ApiResponseError ? err.message : "Couldn’t import this source. Try again." });
      setPending(null);
    }
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section aria-labelledby={`${id}-url-title`} className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
        <Globe aria-hidden="true" className="size-6 text-[var(--primary)]" />
        <h2 id={`${id}-url-title`} className="text-lg font-semibold">Public webpage</h2>
        <p className="text-sm text-stone-600">Save a public HTML or plain-text page. Pages that need sign-in or scripts aren’t supported.</p>
        <form onSubmit={(event) => void submit(event, "url")} className="space-y-3">
          <label htmlFor={`${id}-url`} className="block text-sm font-medium">Page URL</label>
          <input id={`${id}-url`} type="url" className={field} required maxLength={2048} value={url} onChange={(event) => setUrl(event.target.value)} />
          {error?.kind === "url" && <p role="alert" className="text-sm text-rose-700">{error.detail}</p>}
          <button type="submit" className={control} disabled={pending !== null}>{pending === "url" ? "Importing…" : "Import webpage"}</button>
        </form>
      </section>
      <section aria-labelledby={`${id}-file-title`} className="space-y-3 rounded-xl border border-stone-200 bg-white p-5">
        <FileText aria-hidden="true" className="size-6 text-[var(--primary)]" />
        <h2 id={`${id}-file-title`} className="text-lg font-semibold">Document</h2>
        <p className="text-sm text-stone-600">Save an original PDF or UTF-8 text file up to 5 MiB. PDFs are kept as downloads; their contents aren’t extracted.</p>
        <form onSubmit={(event) => void submit(event, "file")} className="space-y-3">
          <label htmlFor={`${id}-file`} className="block text-sm font-medium">Select a document</label>
          <input id={`${id}-file`} type="file" accept=".pdf,.txt,application/pdf,text/plain" className={field} required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
          {error?.kind === "file" && <p role="alert" className="text-sm text-rose-700">{error.detail}</p>}
          <button type="submit" className={control} disabled={pending !== null}>{pending === "file" ? "Importing…" : "Import document"}</button>
        </form>
      </section>
    </div>
  );
}
