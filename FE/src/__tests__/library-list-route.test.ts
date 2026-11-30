import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/library/route";

const mocks = vi.hoisted(() => ({ getAuthUser: vi.fn(), createAuthenticatedClient: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ getAuthUser: mocks.getAuthUser }));
vi.mock("@/lib/server/supabaseAdmin", () => ({ createAuthenticatedClient: mocks.createAuthenticatedClient }));

const fetchRows = vi.fn<typeof fetch>();
const db = createClient("https://example.invalid", "fixture-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: fetchRows },
});
const requests = () => fetchRows.mock.calls.map(([url]) => new URL(String(url)).searchParams);
const list = (params = new URLSearchParams()) =>
  GET(new NextRequest("http://localhost/api/v1/library?" + params.toString()));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAuthUser.mockResolvedValue({ id: "fixture-owner", token: "fixture-token" });
  mocks.createAuthenticatedClient.mockReturnValue(db);
});

it("counts the owned matches before applying a stable range and quotes literal search", async () => {
  fetchRows.mockResolvedValueOnce(new Response(JSON.stringify([{
    id: "matching-row", title: "Fixture", content_type: "book", overview: "Manual note",
  }]), { headers: { "Content-Range": "20-20/21", "Content-Type": "application/json" } }));
  const res = await list(new URLSearchParams({
    offset: "20", sort_by: "title", order: "asc", consumption_status: "completed",
    search: String.raw`50%_* ("plan"), \notes`,
  }));
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ total: 21, items: [{ id: "matching-row" }] });
  const [params] = requests();
  expect(params.get("limit")).toBe("20");
  expect(params.get("offset")).toBe("20");
  expect(params.get("order")).toBe("title.asc.nullslast,created_at.desc,id.desc");
  expect(params.get("user_id")).toBe("eq.fixture-owner");
  expect(params.get("archived")).toBe("eq.false");
  expect(params.has("favorite")).toBe(false);
  expect(params.get("consumption_status")).toBe("eq.completed");
  expect(params.get("or")).toBe("(" + ["title", "creator", "subcategory", "genre", "overview"]
    .map((field) => field + String.raw`.imatch."50%_\\* \\(\"plan\"\\), \\\\notes"`).join(",") + ")");
});

it.each([
  "limit=0", "limit=101", "limit=5records", "limit=1.5",
  "offset=-1", "offset=4.5", "offset=9007199254740992",
])("rejects invalid pagination %s before starting a query", async (params) => {
  expect((await list(new URLSearchParams(params))).status).toBe(422);
  expect(fetchRows).not.toHaveBeenCalled();
});

it.each([
  "archived=1", "archived=True", "favorite=", "favorite=yes",
  "tag=+++",
  `collection=${"a".repeat(49)}`,
])("rejects invalid organization filter %s before starting a query", async (params) => {
  expect((await list(new URLSearchParams(params))).status).toBe(422);
  expect(fetchRows).not.toHaveBeenCalled();
});

it("filters exact normalized JSONB labels and returns the organization fields", async () => {
  const organization = { favorite: false, archived: true, tags: ['tv, "film"'], collections: ["watch later"] };
  fetchRows.mockResolvedValueOnce(new Response(JSON.stringify([{
    id: "matching-row", title: "Fixture", content_type: "movie", ...organization,
  }]), { headers: { "Content-Range": "0-0/1", "Content-Type": "application/json" } }));

  const res = await list(new URLSearchParams({
    archived: "true", favorite: "false", tag: '  TV,  "Film" ', collection: " Watch\tLater ",
  }));

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ total: 1, items: [organization] });
  const [params] = requests();
  expect(params.get("user_id")).toBe("eq.fixture-owner");
  expect(params.get("archived")).toBe("eq.true");
  expect(params.get("favorite")).toBe("eq.false");
  expect(params.get("tags")).toBe("cs." + JSON.stringify(organization.tags));
  expect(params.get("collections")).toBe("cs." + JSON.stringify(organization.collections));
});

it("returns an empty page with the filtered total if a last page vanished", async () => {
  fetchRows
    .mockResolvedValueOnce(new Response(JSON.stringify({ code: "PGRST103", message: "Out of range" }), { status: 416 }))
    .mockResolvedValueOnce(new Response(null, { headers: { "Content-Range": "0-18/19" } }));
  const res = await list(new URLSearchParams({
    offset: "20", verification_status: "needs_review", search: "note",
    archived: "true", favorite: "true", tag: "TV", collection: "Watch Later",
  }));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ items: [], total: 19 });
  const [page, count] = requests();
  for (const field of ["user_id", "verification_status", "archived", "favorite", "tags", "collections", "or"]) {
    expect(count.get(field)).toBe(page.get(field));
  }
  expect(count.has("offset")).toBe(false);
  expect(fetchRows.mock.calls[1][1]?.method).toBe("HEAD");
});
