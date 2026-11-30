import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";
import { GET, PATCH } from "@/app/api/v1/library/[id]/route";
import { POST } from "@/app/api/v1/library/route";

const mocks = vi.hoisted(() => ({ getAuthUser: vi.fn(), createAuthenticatedClient: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ getAuthUser: mocks.getAuthUser }));
vi.mock("@/lib/server/supabaseAdmin", () => ({ createAuthenticatedClient: mocks.createAuthenticatedClient }));

const fetchRows = vi.fn<typeof fetch>();
const db = createClient("https://example.invalid", "fixture-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: fetchRows },
});
const listUrl = "http://localhost/api/v1/library";
const itemUrl = listUrl + "/fixture-item";
const context = { params: Promise.resolve({ id: "fixture-item" }) };
const row = { id: "fixture-item", title: "Fixture", content_type: "book", user_id: "fixture-owner" };
const defaults = { favorite: false, archived: false, tags: [], collections: [] };
const patch = (body: Record<string, unknown>) =>
  PATCH(new NextRequest(itemUrl, { method: "PATCH", body: JSON.stringify(body) }), context);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getAuthUser.mockResolvedValue({ id: "fixture-owner", token: "fixture-token" });
  mocks.createAuthenticatedClient.mockReturnValue(db);
});

it("patches only the requested values on an owned item and returns its organization fields", async () => {
  const organization = { favorite: false, archived: true, tags: ["science fiction", "film"], collections: [] };
  fetchRows.mockResolvedValueOnce(Response.json({ ...row, ...organization }));

  const res = await patch({
    user_id: "different-user", favorite: false, archived: true,
    tags: ["  Science \t Fiction ", " science fiction", "FILM", "Film "], collections: [],
  });

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject(organization);
  const [[url, init]] = fetchRows.mock.calls;
  const filters = new URL(String(url)).searchParams;
  expect(filters.get("id")).toBe("eq.fixture-item");
  expect(filters.get("user_id")).toBe("eq.fixture-owner");
  expect(JSON.parse(String(init?.body))).toEqual({ ...organization, updated_at: expect.any(String) });
});

it("applies the limit after deduplication and leaves omitted organization fields untouched", async () => {
  const tags = Array.from({ length: 24 }, (_, i) => `tag ${i}`);
  fetchRows.mockResolvedValueOnce(Response.json({ ...row, ...defaults, tags }));

  expect((await patch({ tags: [...tags, " TAG  0 "] })).status).toBe(200);
  const [[, init]] = fetchRows.mock.calls;
  expect(JSON.parse(String(init?.body))).toEqual({ tags, updated_at: expect.any(String) });
});

it.each([
  { favorite: "true" }, { favorite: null }, { archived: 0 }, { archived: null },
  { tags: null }, { collections: "test" }, { tags: ["ok", 3] }, { collections: [" \t "] },
  { tags: ["a".repeat(49)] }, { collections: Array.from({ length: 25 }, (_, i) => `list ${i}`) },
])("rejects invalid organization edits %j without writing", async (body) => {
  expect((await patch(body)).status).toBe(422);
  expect(fetchRows).not.toHaveBeenCalled();
});

it("does not silently remove an organization update if its migration is missing", async () => {
  fetchRows.mockResolvedValueOnce(Response.json({
    code: "PGRST204", message: "Could not find the 'archived' column of 'library_items' in the schema cache",
  }, { status: 400 }));

  expect((await patch({ archived: true, title: "Another title" })).status).toBe(500);
  expect(fetchRows).toHaveBeenCalledTimes(1);
});

it("keeps archived items accessible by their owned detail URL", async () => {
  const organization = { ...defaults, archived: true, favorite: true };
  fetchRows.mockResolvedValueOnce(Response.json([{ ...row, ...organization }]));

  const res = await GET(new NextRequest(itemUrl), context);

  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject(organization);
  const filters = new URL(String(fetchRows.mock.calls[0][0])).searchParams;
  expect(filters.get("id")).toBe("eq.fixture-item");
  expect(filters.get("user_id")).toBe("eq.fixture-owner");
  expect(filters.has("archived")).toBe(false);
});

it("returns not found when the owner-scoped organization update matches no item", async () => {
  fetchRows.mockResolvedValueOnce(Response.json([]));
  expect((await patch({ favorite: true })).status).toBe(404);
});

it("returns database organization defaults on manual creation", async () => {
  fetchRows.mockResolvedValueOnce(Response.json({ ...row, ...defaults }, { status: 201 }));

  const res = await POST(new NextRequest(listUrl, { method: "POST", body: JSON.stringify({ title: "Fixture" }) }));

  expect(res.status).toBe(201);
  expect(await res.json()).toMatchObject(defaults);
});
