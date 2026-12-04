import { ExternalLink } from "lucide-react";
import type { NewsArticle as Article } from "@/types/news";

export function NewsDate({ value, includeTime = false }: { value: string | null; includeTime?: boolean }) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return <>Date unavailable</>;
  return <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, {
    dateStyle: "medium",
    ...(includeTime && { timeStyle: "short" }),
  })}</time>;
}

function originalHref(value: string) {
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function NewsArticle({ article, children }: { article: Article; children?: React.ReactNode }) {
  const href = originalHref(article.url);
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-4">
      <div className="min-w-0 flex-1 basis-48 space-y-1">
        <p className="text-xs font-semibold text-[var(--primary-hover)]">{article.source}</p>
        <h3 className="font-semibold leading-snug wrap-anywhere">
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" className="hover:text-[var(--primary-hover)] hover:underline">
              {article.title} <ExternalLink className="inline size-3.5 align-baseline text-stone-500" aria-hidden="true" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : article.title}
        </h3>
        <p className="flex flex-wrap gap-x-2 text-xs leading-relaxed text-stone-600">
          <span>{article.topic} · {article.region}</span>
          <span><NewsDate value={article.published_at} /></span>
        </p>
      </div>
      {children}
    </div>
  );
}
