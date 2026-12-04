import { useEffect, useState, type FormEvent } from "react";
import { Bookmark, RefreshCw } from "lucide-react";
import { ApiResponseError, createNewsBriefing, getNewsArticles, refreshNewsSources, setNewsArticleSaved } from "@/lib/api";
import type { NewsArticle as Article, NewsArticlePage, NewsBriefing, NewsSourceStatus } from "@/types/news";
import { NewsArticle, NewsDate } from "./NewsArticle";
import { NewsPagination } from "./NewsPagination";

const emptyFilters = { q: "", topic: "", region: "" };
const fieldClass = "min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm";
const sourceStates: Record<NewsSourceStatus["state"], string> = {
  not_fetched: "Not fetched",
  fresh: "Fresh",
  stale: "Stale",
  failed: "Failed",
};

export function NewsFeed({ onBriefingCreated }: { onBriefingCreated: (briefing: NewsBriefing) => void }) {
  const [draft, setDraft] = useState(emptyFilters);
  const [query, setQuery] = useState({ filters: emptyFilters, savedOnly: false, page: 1 });
  const [result, setResult] = useState<{ query: typeof query; data: NewsArticlePage | null }>();
  const [sources, setSources] = useState<NewsSourceStatus[]>();
  const [pending, setPending] = useState<"refresh" | "save" | "briefing" | null>(null);
  const [error, setError] = useState("");
  const settled = result?.query === query;
  const data = settled ? result.data : null;
  const topics = [...new Set(sources?.flatMap(({ topic }) => topic ? [topic] : []))].sort();
  const regions = [...new Set(sources?.flatMap(({ region }) => region ? [region] : []))].sort();

  useEffect(() => {
    const controller = new AbortController();
    void getNewsArticles(query.filters, query.savedOnly, query.page, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setResult({ query, data });
          setSources(data.sources);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ query, data: null });
      });
    return () => controller.abort();
  }, [query]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setQuery({ ...query, filters: { ...draft, q: draft.q.trim() }, page: 1 });
  }

  async function refresh() {
    setPending("refresh");
    setError("");
    try {
      const { sources } = await refreshNewsSources();
      setSources(sources);
      setQuery((current) => ({ ...current, page: 1 }));
    } catch (error) {
      setError(error instanceof ApiResponseError && error.status === 429
        ? "Sources can be refreshed once every 15 minutes. Try again after the cooldown."
        : "Couldn’t refresh sources. Any previously loaded articles are still available.");
    } finally {
      setPending(null);
    }
  }

  async function toggleSaved(article: Article) {
    setPending("save");
    setError("");
    try {
      const updated = await setNewsArticleSaved(article.id, !article.saved);
      if (query.savedOnly && !updated.saved) {
        setQuery({ ...query, page: data?.items.length === 1 ? Math.max(1, query.page - 1) : query.page });
      } else {
        setResult((current) => current?.data && current.query === query ? {
          query,
          data: { ...current.data, items: current.data.items.map((item) => item.id === updated.id ? updated : item) },
        } : current);
      }
    } catch {
      setError("Couldn’t change this article’s saved status. Try again.");
    } finally {
      setPending(null);
    }
  }

  async function generate() {
    setPending("briefing");
    setError("");
    try {
      onBriefingCreated(await createNewsBriefing(query.filters));
    } catch (error) {
      setError(error instanceof ApiResponseError && error.status === 422
        ? "No articles match these briefing filters. Broaden your filters or refresh sources."
        : "Couldn’t create a briefing. Try again.");
    } finally {
      setPending(null);
    }
  }

  const unapplied = draft.q.trim() !== query.filters.q || draft.topic !== query.filters.topic || draft.region !== query.filters.region;

  return (
    <div className="min-w-0 space-y-4">
      <section aria-labelledby="news-feed-title" className="mm-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="news-feed-title" className="text-lg font-semibold">Articles</h2>
            <p className="mt-1 text-sm text-stone-600">Browse headlines collected by MediaMind.</p>
          </div>
          <button type="button" className="mm-secondary" disabled={!settled || pending !== null} onClick={() => void refresh()}>
            <RefreshCw className={`size-4 ${pending === "refresh" ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
            {pending === "refresh" ? "Refreshing…" : "Refresh sources"}
          </button>
        </div>
        <div className="my-4 space-y-2 rounded-xl bg-stone-50 p-3 text-xs text-stone-600" aria-live="polite">
          <h3 className="font-semibold text-stone-800">Source status</h3>
          <p>Refreshing contacts the listed publishers from MediaMind’s server. Your filters and browsing activity aren’t sent.</p>
          {sources?.length ? (
            <ul className="flex flex-wrap gap-2">
              {sources.map(({ source, state, checked_at }) => (
                <li key={source} className="rounded-lg border border-stone-200 bg-white px-2 py-1">
                  <span className="font-semibold text-stone-800">{source}</span> · {sourceStates[state]}
                  {checked_at && <> · Checked <NewsDate value={checked_at} includeTime /></>}
                </li>
              ))}
            </ul>
          ) : <p>{!sources && !settled ? "Loading source status…" : "No source status available."}</p>}
        </div>
        <form aria-label="Article filters" onSubmit={apply} className="space-y-3">
          <fieldset disabled={pending !== null} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium sm:col-span-2">
              Search articles
              <input type="search" maxLength={160} className={fieldClass} value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} />
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Topic
              <select value={draft.topic} className={fieldClass} onChange={(event) => setDraft({ ...draft, topic: event.target.value })}>
                <option value="">All topics</option>
                {topics.map((topic) => <option key={topic}>{topic}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              Region
              <select value={draft.region} className={fieldClass} onChange={(event) => setDraft({ ...draft, region: event.target.value })}>
                <option value="">All regions</option>
                {regions.map((region) => <option key={region}>{region}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <button type="submit" className="mm-secondary">Apply filters</button>
              <label className="inline-flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={query.savedOnly} onChange={(event) => {
                  setError("");
                  setQuery({ ...query, savedOnly: event.target.checked, page: 1 });
                }} />
                Saved only
              </label>
            </div>
          </fieldset>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-stone-100 pt-3">
          <button type="button" className="mm-primary" disabled={unapplied || !data || pending !== null} onClick={() => void generate()}>
            {pending === "briefing" ? "Generating…" : "Generate briefing"}
          </button>
          <p className="max-w-56 text-xs text-stone-600">
            {unapplied ? "Apply your changes before generating a briefing." : "Uses the applied search, topic, and region. Saved only does not apply."}
          </p>
        </div>
      </section>
      <section aria-label="Article results" className="mm-surface px-4 py-3 sm:px-5">
        {error && <p role="alert" className="mb-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        {!settled ? <p role="status" className="py-2 text-sm text-stone-600">Loading articles…</p> : !data ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-rose-800">Couldn’t load articles.</p>
            <button type="button" className="mm-secondary" disabled={pending !== null} onClick={() => setQuery({ ...query })}>Retry articles</button>
          </div>
        ) : (
          <>
            <p role="status" className="py-2 text-sm text-stone-600">
              {data.total === 0 ? (query.savedOnly ? "No saved articles match your filters." : "No articles match your filters. Try broadening them or refreshing sources.") :
                data.items.length ? `${data.total} ${data.total === 1 ? "article" : "articles"}` : "No articles on this page."}
            </p>
            {data.items.length > 0 && (
              <ul>
                {data.items.map((article) => (
                  <li key={article.id} className="border-b border-stone-100 last:border-0">
                    <NewsArticle article={article}>
                      <button type="button" className="mm-secondary" disabled={pending !== null}
                        aria-label={`${article.saved ? "Unsave" : "Save"} ${article.title}`} onClick={() => void toggleSaved(article)}>
                        <Bookmark aria-hidden="true" className={`size-4 ${article.saved ? "fill-current text-[var(--primary-hover)]" : ""}`} />
                        {article.saved ? "Unsave" : "Save"}
                      </button>
                    </NewsArticle>
                  </li>
                ))}
              </ul>
            )}
            {pending === null && <NewsPagination label="Article pages" page={data.page} total={data.total} onPageChange={(page) => setQuery({ ...query, page })} />}
          </>
        )}
      </section>
    </div>
  );
}
