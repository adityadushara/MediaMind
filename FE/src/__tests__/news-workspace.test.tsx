import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NewsPage from "@/app/news/page";
import { setCachedAccessToken } from "@/lib/api";
import type { NewsArticle, NewsBriefing, NewsSourceStatus } from "@/types/news";

const { auth, apiUrl } = vi.hoisted(() => {
  const apiUrl = "https://mediamind-api.example.test";
  vi.stubEnv("NEXT_PUBLIC_API_URL", apiUrl);
  return { auth: { user: null as { id: string; email: string } | null, isLoading: false }, apiUrl };
});
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ usePathname: () => "/news" , useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const article: NewsArticle = {
  id: "article-1", title: "Orbit update", url: "https://publisher.example.test/orbit",
  topic: "Space", region: "United States", published_at: "2026-11-20T12:00:00Z", source: "Publisher", saved: false,
};
const briefing: NewsBriefing = {
  id: "brief-1", created_at: "2026-11-28T15:00:00Z", q: "orbit", topic: "Space", region: "United States", articles: [article],
};
const checked = "2026-11-29T06:00:00Z";
const stale: NewsSourceStatus = {
  source: article.source, state: "stale", checked_at: checked, topic: article.topic, region: article.region,
};
const requests: { path: string; method: string; params: URLSearchParams; body: unknown }[] = [];
const respond = vi.fn<(path: string, init: RequestInit, params: URLSearchParams) => Response>();

function articlePage(items: NewsArticle[] = [], sources: NewsSourceStatus[] = [stale]) {
  return Response.json({ items, total: items.length, page: 1, sources });
}

beforeEach(() => {
  auth.user = { id: "news-owner", email: "news-owner@example.test" };
  setCachedAccessToken("test-access-token", auth.user.id);
  requests.length = 0;
  respond.mockReset().mockImplementation((path) => {
    if (path === "/articles") return articlePage();
    if (path === "/briefings") return Response.json({ items: [], total: 0, page: 1 });
    return Response.json({ detail: "Unexpected request" }, { status: 500 });
  });
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe(apiUrl);
    expect(url.pathname.startsWith("/api/v1/news/")).toBe(true);
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer test-access-token");
    expect(init.cache).toBe("no-store");
    const path = url.pathname.slice("/api/v1/news".length);
    requests.push({ path, method: init.method || "GET", params: url.searchParams, body: init.body ? JSON.parse(String(init.body)) : null });
    return respond(path, init, url.searchParams);
  }));
});

afterEach(() => {
  setCachedAccessToken(null);
  vi.unstubAllGlobals();
});

describe("News workspace", () => {
  it("guards anonymous visits without calling News endpoints", () => {
    auth.user = null;
    render(<NewsPage />);
    expect(screen.getByText("Sign in to use News")).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it("distinguishes empty results from a rejected empty briefing", async () => {
    respond.mockImplementation((path, init) => {
      if (path === "/articles") return articlePage();
      if (init.method === "POST") return Response.json({ detail: "No matches" }, { status: 422 });
      return Response.json({ items: [], total: 0, page: 1 });
    });
    render(<NewsPage />);
    expect(await screen.findByText(/No articles match your filters/)).toBeTruthy();
    expect(await screen.findByText(/No briefings yet/)).toBeTruthy();
    expect(requests.every(({ method }) => method === "GET")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Generate briefing" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "No articles match these briefing filters. Broaden your filters or refresh sources.");
    expect(screen.queryByRole("heading", { name: "Briefing detail" })).toBeNull();
  });

  it("displays source state, refreshes only on request, and retains articles when refresh fails", async () => {
    let refreshes = 0;
    const fresh: NewsSourceStatus = { ...stale, state: "fresh" };
    respond.mockImplementation((path) => {
      if (path === "/articles") return articlePage([article], [refreshes ? fresh : stale]);
      if (path === "/refresh") {
        refreshes++;
        return refreshes === 1 ? Response.json({ sources: [fresh] }) : Response.json({ detail: "Unavailable" }, { status: 503 });
      }
      return Response.json({ items: [], total: 0, page: 1 });
    });
    render(<NewsPage />);
    const original = await screen.findByRole("link", { name: /Orbit update/ });
    expect(original.getAttribute("href")).toBe(article.url);
    expect(original.getAttribute("target")).toBe("_blank");
    expect(original.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/· Stale/)).toBeTruthy();
    expect(refreshes).toBe(0);
    const refresh = screen.getByRole("button", { name: "Refresh sources" });
    fireEvent.click(refresh);
    await waitFor(() => expect(requests.filter(({ path }) => path === "/articles")).toHaveLength(2));
    expect(await screen.findByText(/· Fresh/)).toBeTruthy();
    fireEvent.click(refresh);
    expect(await screen.findByText(/Couldn’t refresh sources/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Orbit update/ })).toBeTruthy();
    expect(requests.filter(({ path }) => path === "/refresh").map(({ method }) => method)).toEqual(["POST", "POST"]);
  });

  it("retries list failures without refreshing publishers", async () => {
    let articleReads = 0;
    respond.mockImplementation((path) => path === "/articles"
      ? (++articleReads === 1 ? Response.json({ detail: "Unavailable" }, { status: 503 }) : articlePage())
      : Response.json({ items: [], total: 0, page: 1 }));
    render(<NewsPage />);
    expect(await screen.findByText("Couldn’t load articles.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry articles" }));
    expect(await screen.findByText(/No articles match your filters/)).toBeTruthy();
    expect(requests.every(({ method }) => method === "GET")).toBe(true);
  });

  it("explains the refresh cooldown on rate limit", async () => {
    respond.mockImplementation((path) => {
      if (path === "/articles") return articlePage();
      if (path === "/refresh") return Response.json({ detail: "Rate limited" }, { status: 429 });
      return Response.json({ items: [], total: 0, page: 1 });
    });
    render(<NewsPage />);
    expect(await screen.findByText(/Your filters and browsing activity aren’t sent/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh sources" }));
    expect(await screen.findByText(/refreshed once every 15 minutes/)).toBeTruthy();
  });

  it("saves one article, filters saved articles, and removes it on unsave", async () => {
    let saved = false;
    respond.mockImplementation((path, init, params) => {
      if (path === "/articles") {
        expect(params.get("page")).toBe("1");
        return articlePage(params.get("saved_only") === "true" && !saved ? [] : [{ ...article, saved }]);
      }
      if (path === "/articles/article-1/saved") {
        saved = JSON.parse(String(init.body)).saved;
        return Response.json({ ...article, saved });
      }
      return Response.json({ items: [], total: 0, page: 1 });
    });
    render(<NewsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Save Orbit update" }));
    await screen.findByRole("button", { name: "Unsave Orbit update" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Saved only" }));
    fireEvent.click(await screen.findByRole("button", { name: "Unsave Orbit update" }));
    expect(await screen.findByText("No saved articles match your filters.")).toBeTruthy();
    expect(requests.filter(({ method }) => method === "PUT").map(({ body }) => body)).toEqual([{ saved: true }, { saved: false }]);
  });

  it("uses exact applied filters and reopens persisted history with safe cited links", async () => {
    let created = false;
    respond.mockImplementation((path, init) => {
      if (path === "/articles") return articlePage();
      if (path === "/briefings/brief-1") return Response.json({
        ...briefing, articles: [...briefing.articles, { ...article, id: "bad-link", title: "Unsafe recorded link", url: "javascript:alert(1)" }],
      });
      if (init.method === "POST") {
        created = true;
        return Response.json(briefing);
      }
      const { id, created_at, q, topic, region } = briefing;
      return Response.json({ items: created ? [{ id, created_at, q, topic, region }] : [], total: created ? 1 : 0, page: 1 });
    });
    render(<NewsPage />);
    await screen.findByRole("option", { name: "Space" });
    expect(screen.getByRole("searchbox", { name: "Search articles" }).getAttribute("maxlength")).toBe("160");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search articles" }), { target: { value: " orbit " } });
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: "Space" } });
    fireEvent.change(screen.getByLabelText("Region"), { target: { value: "United States" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Saved only" }));
    const generate = screen.getByRole<HTMLButtonElement>("button", { name: "Generate briefing" });
    await waitFor(() => expect(generate.disabled).toBe(false));
    fireEvent.click(generate);
    expect(await screen.findByRole("list", { name: "Cited articles" })).toBeTruthy();
    expect(requests.filter(({ path }) => path === "/articles").at(-1)?.params.toString()).toBe("page=1&saved_only=true&q=orbit&topic=Space&region=United+States");
    expect(requests.find(({ method }) => method === "POST")?.body).toEqual({ q: "orbit", topic: "Space", region: "United States" });
    fireEvent.click(screen.getByRole("button", { name: "Close briefing" }));
    const history = screen.getByRole("region", { name: "Briefing history" });
    fireEvent.click(await within(history).findByRole("button", { name: /Search: “orbit” · Space · United States/ }));
    const citations = await screen.findByRole("list", { name: "Cited articles" });
    expect(within(citations).getByRole("link", { name: /Orbit update/ }).getAttribute("href")).toBe(article.url);
    expect(within(citations).getByText("Unsafe recorded link")).toBeTruthy();
    expect(within(citations).queryByRole("link", { name: /Unsafe recorded link/ })).toBeNull();
    expect(requests.some(({ path, method }) => path === "/briefings/brief-1" && method === "GET")).toBe(true);
  });
});
