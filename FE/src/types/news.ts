export type NewsFilters = { q: string; topic: string; region: string };

export type NewsArticle = {
  id: string;
  title: string;
  url: string;
  source: string;
  topic: string;
  region: string;
  published_at: string | null;
  saved: boolean;
};

export type NewsSourceStatus = {
  source: string;
  state: "not_fetched" | "fresh" | "stale" | "failed";
  checked_at: string | null;
  topic?: string;
  region?: string;
};

type NewsPage<T> = { items: T[]; total: number; page: number };

export type NewsArticlePage = NewsPage<NewsArticle> & { sources: NewsSourceStatus[] };
export type NewsBriefingInfo = { id: string; created_at: string } & {
  [Key in keyof NewsFilters]: string | null;
};
export type NewsBriefingPage = NewsPage<NewsBriefingInfo>;
export type NewsBriefing = NewsBriefingInfo & { articles: NewsArticle[] };
