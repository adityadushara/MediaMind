import { useEffect, useRef, useState } from "react";
import { ChevronRight, FileText } from "lucide-react";
import { getNewsBriefing, getNewsBriefings } from "@/lib/api";
import type { NewsBriefing, NewsBriefingInfo, NewsBriefingPage } from "@/types/news";
import { NewsArticle, NewsDate } from "./NewsArticle";
import { NewsPagination } from "./NewsPagination";

function filterLabel({ q, topic, region }: NewsBriefingInfo) {
  return [q ? `Search: “${q}”` : "", topic, region].filter(Boolean).join(" · ") || "All articles";
}

function BriefingDetail({ selection, onClose }: { selection: NewsBriefing | string; onClose: () => void }) {
  const [result, setResult] = useState<NewsBriefing | null | undefined>(() => typeof selection === "string" ? undefined : selection);
  const [retry, setRetry] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => { headingRef.current?.focus(); }, []);

  useEffect(() => {
    if (typeof selection !== "string") return;
    const controller = new AbortController();
    void getNewsBriefing(selection, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch(() => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [selection, retry]);

  return (
    <section id="briefing-detail" aria-labelledby="briefing-detail-title" className="mm-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="briefing-detail-title" tabIndex={-1} className="text-lg font-semibold" ref={headingRef}>
          Briefing detail
        </h2>
        <button type="button" className="mm-secondary" onClick={onClose}>Close briefing</button>
      </div>
      {result === undefined ? <p role="status" className="mt-3 text-sm text-stone-600">Loading briefing…</p> : result === null ? (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm text-rose-800">Couldn’t load this briefing.</p>
          <button type="button" className="mm-secondary" onClick={() => {
            setResult(undefined);
            setRetry((value) => value + 1);
          }}>Retry briefing</button>
        </div>
      ) : (
        <>
          <p className="mt-2 text-xs text-stone-600"><NewsDate value={result.created_at} includeTime /></p>
          <p className="mt-1 wrap-anywhere text-sm text-stone-700">{filterLabel(result)}</p>
          <p className="mt-4 border-b border-stone-200 pb-2 text-xs font-semibold uppercase tracking-wide text-stone-600">Cited articles</p>
          {result.articles.length ? (
            <ol aria-label="Cited articles" className="divide-y divide-stone-100">
              {result.articles.map((article) => <li key={article.id}><NewsArticle article={article} /></li>)}
            </ol>
          ) : <p className="mt-3 text-sm text-stone-600">No cited articles are available.</p>}
        </>
      )}
    </section>
  );
}

export function NewsHistory({ selection, onSelection }: {
  selection: NewsBriefing | string | null;
  onSelection: (id: string | null) => void;
}) {
  const [request, setRequest] = useState({ page: 1 });
  const [result, setResult] = useState<{ request: typeof request; data: NewsBriefingPage | null }>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const settled = result?.request === request;
  const data = settled ? result.data : null;
  const selectedId = typeof selection === "string" ? selection : selection?.id;

  useEffect(() => {
    const controller = new AbortController();
    void getNewsBriefings(request.page, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ request, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ request, data: null }); });
    return () => controller.abort();
  }, [request]);

  return (
    <aside aria-label="Briefings" className="min-w-0 space-y-4">
      <section aria-labelledby="briefing-history-title" className="mm-surface p-4 sm:p-5">
        <h2 id="briefing-history-title" className="flex scroll-mt-20 items-center gap-2 text-lg font-semibold" tabIndex={-1} ref={headingRef}>
          <FileText className="size-5 text-[var(--primary)]" aria-hidden="true" /> Briefing history
        </h2>
        <p className="mt-1 text-sm text-stone-600">Open private briefings saved to your account.</p>
        {!settled ? <p role="status" className="mt-3 text-sm text-stone-600">Loading briefing history…</p> : !data ? (
          <div className="mt-3 space-y-2">
            <p role="alert" className="text-sm text-rose-800">Couldn’t load briefing history.</p>
            <button type="button" className="mm-secondary" onClick={() => setRequest({ ...request })}>Retry history</button>
          </div>
        ) : (
          <>
            {data.items.length ? (
              <ul className="my-3 space-y-1">
                {data.items.map((briefing) => (
                  <li key={briefing.id}>
                    <button type="button" aria-pressed={briefing.id === selectedId} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-transparent p-2 text-left hover:bg-stone-50 aria-pressed:border-[#cdd1ff] aria-pressed:bg-[var(--primary-soft)]" onClick={() => onSelection(briefing.id)}>
                      <span className="min-w-0">
                        <span className="block wrap-anywhere text-sm font-semibold">{filterLabel(briefing)}</span>
                        <span className="block text-xs text-stone-600"><NewsDate value={briefing.created_at} includeTime /></span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-stone-500" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 rounded-lg bg-stone-50 p-3 text-sm text-stone-600">
                {data.total ? "No briefings on this page." : "No briefings yet. Generate one to save it here."}
              </p>
            )}
            <NewsPagination label="Briefing history pages" page={data.page} total={data.total} onPageChange={(page) => setRequest({ page })} />
          </>
        )}
      </section>
      {selection && (
        <BriefingDetail key={selectedId} selection={selection} onClose={() => {
          onSelection(null);
          headingRef.current?.focus();
        }} />
      )}
    </aside>
  );
}
