// @vitest-environment node

import { NextRequest, after } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/assets/upload/route";
import { uploadImage } from "@/lib/server/storage";

const { db, remove } = vi.hoisted(() => ({ db: { from: vi.fn() }, remove: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("next/server")>(),
  after: vi.fn(),
}));
vi.mock("@/lib/server/auth", () => ({
  getAuthUser: async () => ({ id: "owner", token: "token" }),
}));
vi.mock("@/lib/server/supabaseAdmin", () => ({
  createAuthenticatedClient: () => db,
}));
vi.mock("@/lib/server/processJob", () => ({ processJob: vi.fn() }));
vi.mock("@/lib/server/storage", () => ({
  uploadImage: vi.fn(),
  getStorageBucket: () => "screenshots",
  getStorageClient: () => ({ storage: { from: () => ({ remove }) } }),
}));

function request(names: string[], force = true, key?: string) {
  const body = new FormData();
  for (const name of names) {
    body.append("files", new File([
      name.startsWith("bad") ? "invalid image" : Uint8Array.from(Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=",
        "base64"
      )),
      name,
    ], name, { type: "image/png" }));
  }
  return new NextRequest(`http://localhost/api/v1/assets/upload?force_reupload=${force}`, {
    method: "POST",
    body,
    headers: key ? { "Idempotency-Key": key } : undefined,
  });
}

describe("Next upload batch isolation", () => {
  const assets: Record<string, unknown>[] = [];
  const jobs: Record<string, unknown>[] = [];
  const insert = vi.fn();
  const deleteItem = vi.fn();

  beforeEach(() => {
    vi.resetAllMocks();
    remove.mockResolvedValue({ error: null });
    deleteItem.mockResolvedValue({ error: null });
    assets.length = 0;
    jobs.length = 0;
    vi.mocked(uploadImage).mockResolvedValue({ path: "owner/original.png", storedInBucket: true });
    insert.mockImplementation((table: string, row: Record<string, unknown>) => {
      if (table === "source_assets") assets.push(row);
      if (table === "processing_jobs") jobs.push(row);
      return { error: null };
    });
    db.from.mockImplementation((table: string) => {
      const filters: Record<string, unknown> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return query;
        },
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({
          data: (table === "source_assets" ? assets : table === "processing_jobs" ? jobs : [])
            .find((row) => Object.entries(filters).every(([column, value]) => row[column] === value)) ?? null,
          error: null,
        }),
        insert: async (row: Record<string, unknown>) => insert(table, row),
        delete: () => ({
          eq: (column: string, value: unknown) => ({
            eq: (secondColumn: string, secondValue: unknown) =>
              deleteItem(table, { [column]: value, [secondColumn]: secondValue }),
          }),
        }),
      };
      return query;
    });
  });

  it("keeps processing after a storage exception and rejects invalid files by name", async () => {
    vi.mocked(uploadImage)
      .mockResolvedValueOnce({ path: "owner/first.png", storedInBucket: true })
      .mockRejectedValueOnce(new Error("Private storage diagnostics"));

    const response = await POST(request(["first.png", "storage.png", "bad.png", "last.png"]));
    const result = await response.json();

    expect(response.status).toBe(202);
    expect(result.total_count).toBe(2);
    expect(result.assets.map((asset: { file_name: string }) => asset.file_name)).toEqual(["first.png", "last.png"]);
    expect(result.errors).toEqual([
      { file_name: "storage.png", error: expect.stringMatching(/could not save/i) },
      { file_name: "bad.png", error: expect.stringMatching(/not a supported image/i) },
    ]);
    expect(jobs).toHaveLength(2);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it("reports a failed job insert without claiming success and retries the saved source", async () => {
    const persist = insert.getMockImplementation()!;
    let failOnce = true;
    insert.mockImplementation((table, row) => {
      if (table === "processing_jobs" && failOnce) {
        failOnce = false;
        return { error: { message: "Private database diagnostics" } };
      }
      return persist(table, row);
    });

    const response = await POST(request(["retry.png"], false));
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      total_count: 0,
      assets: [],
      errors: [{ file_name: "retry.png", error: expect.stringMatching(/could not save/i) }],
    });
    expect(after).not.toHaveBeenCalled();

    const retry = await POST(request(["retry.png"], false));
    expect(retry.status).toBe(202);
    expect(await retry.json()).toMatchObject({
      assets: [{ asset_id: assets[0].id, file_name: "retry.png", is_duplicate: false }],
      errors: [],
    });
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(remove).not.toHaveBeenCalled();
  });

  it("replays both accepted files and still reports invalid files with a batch idempotency key", async () => {
    const names = ["first.png", "bad.png", "last.png"];
    const first = await (await POST(request(names, true, "batch"))).json();
    const replay = await (await POST(request(names, true, "batch"))).json();

    expect(replay.total_count).toBe(2);
    expect(replay.errors).toEqual(first.errors);
    expect(replay.assets).toMatchObject([
      { asset_id: first.assets[0].asset_id, is_duplicate: true },
      { asset_id: first.assets[1].asset_id, is_duplicate: true },
    ]);
    expect(uploadImage).toHaveBeenCalledTimes(2);
  });

  it.each(["42501", "08006"])("only removes bucket objects on a definitive DB rejection (%s)", async (code) => {
    insert.mockReturnValue({ error: { code, message: "Database write error" } });

    const response = await POST(request(["source.png"]));
    expect(response.status).toBe(500);
    if (code === "42501") {
      expect(remove).toHaveBeenCalledWith(["owner/original.png"]);
    } else {
      expect(remove).not.toHaveBeenCalled();
    }
    expect(after).not.toHaveBeenCalled();
  });

  it("removes an unlinked placeholder but preserves the screenshot and processing job", async () => {
    const persist = insert.getMockImplementation()!;
    insert.mockImplementation((table, row) => table === "item_sources"
      ? { error: { message: "Link write failed" } }
      : persist(table, row));

    const response = await POST(request(["source.png"]));
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      assets: [{ file_name: "source.png", library_item_id: null }],
      errors: [],
    });
    expect(deleteItem).toHaveBeenCalledWith("library_items", { id: expect.any(String), user_id: "owner" });
    expect(remove).not.toHaveBeenCalled();
    expect(after).toHaveBeenCalledTimes(1);
  });
});
