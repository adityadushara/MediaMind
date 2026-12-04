"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { BookOpen, Sparkles } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { analyzeLibrary, getLibraryItemDetail, supportsIntelligence } from "@/lib/api";
import type { IntelligenceMode, IntelligenceResponse } from "@/types";
import { IntelligenceSelection, type SelectableItem } from "./IntelligenceSelection";

const modes: Record<IntelligenceMode, { label: string; action: string }> = {
  ask: { label: "Ask", action: "Ask your library" },
  summary: { label: "Summarize", action: "Summarize item" },
  compare: { label: "Compare", action: "Compare items" },
};
type Run = { label: string; response: IntelligenceResponse };

function AnalysisResult({ response }: { response: IntelligenceResponse }) {
  const citations = new Map(response.citations.map((citation) => [citation.item_id, citation]));
  return (
    <section aria-labelledby="analysis-result-title" className="space-y-3 rounded-xl border border-stone-200 bg-white p-5" aria-live="polite">
      <h2 id="analysis-result-title" className="flex items-center gap-2 font-semibold">
        <BookOpen aria-hidden="true" className="size-5 text-[var(--primary)]" />
        {response.status === "insufficient_evidence" ? "Not enough saved evidence" : response.method === "gemini" ? "Gemini analysis" : "Saved evidence"}
      </h2>
      {response.points.length > 0 && (
        <ol className="space-y-3">
          {response.points.map((point, index) => (
            <li key={index} className="space-y-2 rounded-lg border border-stone-200 bg-[var(--background)] p-3">
              <p className="whitespace-pre-wrap wrap-anywhere text-sm leading-relaxed">{point.text}</p>
              <ul aria-label="Cited library items" className="flex flex-wrap gap-2">
                {point.item_ids.map((id) => {
                  const citation = citations.get(id);
                  return citation && (
                    <li key={id}>
                      <Link href={`/library/${encodeURIComponent(citation.item_id)}`} className="inline-flex min-h-9 items-center rounded-md border border-[#cdd1ff] bg-white px-2 text-sm font-semibold text-[var(--primary-hover)] hover:underline">
                        {citation.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
      <p className="text-sm text-stone-600">{response.limitations}</p>
      {response.model_name && <p className="text-xs text-stone-600">{response.model_name} · {response.prompt_version}</p>}
    </section>
  );
}

export function IntelligenceWorkspace({ initialItem }: { initialItem: string | null }) {
  const questionId = useId();
  const [mode, setMode] = useState<IntelligenceMode>(initialItem ? "summary" : "ask");
  const [question, setQuestion] = useState("");
  const [selected, setSelected] = useState<SelectableItem[]>([]);
  const [selectionMessage, setSelectionMessage] = useState("");
  const [useGemini, setUseGemini] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [activeRun, setActiveRun] = useState(0);

  useEffect(() => {
    if (!supportsIntelligence || !initialItem) return;
    let current = true;
    void getLibraryItemDetail(initialItem).then(({ id, title, creator, content_type, verification_status }) => {
      if (!current) return;
      if (verification_status === "verified" || verification_status === "manual_entry") {
        setSelected((items) => items.length ? items : [{ id, title, creator, content_type }]);
      } else {
        setSelectionMessage("Choose a verified or manually added item to summarize.");
      }
    }).catch(() => {
      if (current) setSelectionMessage("Couldn’t load that item. Choose an eligible saved item below.");
    });
    return () => { current = false; };
  }, [initialItem]);

  const canRun = mode === "ask" ? Boolean(question.trim()) : mode === "summary" ? selected.length === 1 : selected.length >= 2;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRun || pending) return;
    const text = question.trim();
    setPending(true);
    setError("");
    setUseGemini(false);
    try {
      const response = await analyzeLibrary({
        mode,
        ...(mode === "ask" ? { question: text } : { item_ids: selected.map(({ id }) => id) }),
        use_gemini: useGemini,
      });
      const label = mode === "ask" ? text : mode === "summary" ? selected[0].title : `Compare ${selected.length} saved items`;
      setRuns((history) => [{ label, response }, ...history].slice(0, 4));
      setActiveRun(0);
    } catch {
      setError("Couldn’t run this request. Your question and selection are still here.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-[#14172a]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:p-8">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Sparkles aria-hidden="true" className="size-6 text-[var(--primary)]" /> Intelligence
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-stone-600">Ask about verified and manually added items, or compare what you’ve saved. Every result links back to its library evidence.</p>
          </div>
          {supportsIntelligence ? (
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <form onSubmit={(event) => void submit(event)} className="space-y-4 rounded-xl border border-stone-200 bg-white p-5">
                <div role="group" aria-label="Analysis mode" className="flex flex-wrap gap-2">
                  {(Object.keys(modes) as IntelligenceMode[]).map((choice) => (
                    <button key={choice} type="button" disabled={pending} aria-pressed={mode === choice} onClick={() => {
                      setMode(choice);
                      setError("");
                      if (choice === "summary") setSelected((values) => values.slice(0, 1));
                    }} className="min-h-11 rounded-lg border border-stone-200 px-3 text-sm font-semibold hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-[var(--primary)] aria-pressed:bg-[var(--primary-soft)] aria-pressed:text-[var(--primary-hover)]">
                      {modes[choice].label}
                    </button>
                  ))}
                </div>
                {mode === "ask" ? (
                  <div className="grid gap-1">
                    <label htmlFor={questionId} className="text-sm font-medium">Question</label>
                    <textarea id={questionId} rows={3} value={question} maxLength={500} onChange={(event) => setQuestion(event.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2.5" />
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-stone-600">{mode === "summary" ? "Choose one saved item." : "Choose two to four saved items."}</p>
                    {selectionMessage && <p className="text-sm text-stone-600">{selectionMessage}</p>}
                    <IntelligenceSelection selected={selected} limit={mode === "summary" ? 1 : 4} onChange={(items) => { setSelected(items); setSelectionMessage(""); }} />
                  </>
                )}
                <div className="space-y-1 rounded-lg bg-stone-50 p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={useGemini} onChange={(event) => setUseGemini(event.target.checked)} disabled={pending} className="size-4 accent-[var(--primary)]" />
                    Use Gemini for this request
                  </label>
                  <p className="text-xs leading-relaxed text-stone-600">Opting in sends the question and limited saved metadata and notes to Google. Leave it off to avoid sending evidence to an AI provider.</p>
                </div>
                {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
                <button type="submit" disabled={!canRun || pending} className="inline-flex min-h-11 items-center rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-white hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] disabled:opacity-60">
                  {pending ? "Gathering evidence…" : modes[mode].action}
                </button>
              </form>
              <div className="space-y-4">
                {runs[activeRun] ? <AnalysisResult response={runs[activeRun].response} /> : (
                  <p className="rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">Your result and linked evidence will appear here.</p>
                )}
                {runs.length > 1 && (
                  <section className="rounded-xl border border-stone-200 bg-white p-4">
                    <h2 className="mb-2 font-semibold">This session</h2>
                    {runs.map((run, index) => (
                      <button key={index} type="button" aria-pressed={activeRun === index} onClick={() => setActiveRun(index)} className="block w-full truncate rounded-md px-2 py-1.5 text-left text-sm hover:bg-stone-100 aria-pressed:bg-[var(--primary-soft)]">{run.label}</button>
                    ))}
                  </section>
                )}
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-stone-200 bg-white p-5 text-sm text-stone-600">Intelligence requires the FastAPI runtime. The existing Ask AI tool remains available from the <Link href="/dashboard" className="font-semibold text-[var(--primary-hover)] underline">dashboard</Link>.</p>
          )}
        </main>
      </div>
    </div>
  );
}
