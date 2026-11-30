// @vitest-environment node

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/v1/assets/[id]/route";

const { getAuthUser, createAuthenticatedClient, getSupabaseAdmin, remove, getBucket } = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  createAuthenticatedClient: vi.fn(),
  getSupabaseAdmin: vi.fn(),
  remove: vi.fn(),
  getBucket: vi.fn(),
}));
vi.mock("@/lib/server/auth", () => ({ getAuthUser }));
vi.mock("@/lib/server/supabaseAdmin", () => ({ createAuthenticatedClient, getSupabaseAdmin }));

const file = "3271347a-ba0c-4f33-9468-ae278c87cdd1.png";
const id = "asset-id";
const selectAsset = vi.fn();
const deleteAsset = vi.fn();

function request() {
  return DELETE(
    new NextRequest(`http://localhost/api/v1/assets/${id}`, { method: "DELETE" }),
    { params: Promise.resolve({ id }) }
  );
}

describe("DELETE source asset", () => {
  let asset: { id: string; user_id: string; file_path: string };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("SUPABASE_STORAGE_BUCKET", "screenshots");
    asset = { id, user_id: "owner", file_path: `owner/${file}` };
    getAuthUser.mockResolvedValue({ id: "owner", token: "token" });
    getSupabaseAdmin.mockReturnValue({ storage: { from: () => ({ remove }), getBucket } });
    getBucket.mockResolvedValue({ data: { id: "screenshots" }, error: null });
    remove.mockResolvedValue({ data: [{ name: asset.file_path }], error: null });
    selectAsset.mockImplementation((filters: Record<string, unknown>) => ({
      data: Object.entries(filters).every(([key, value]) => asset[key as keyof typeof asset] === value)
        ? { file_path: asset.file_path }
        : null,
      error: null,
    }));
    deleteAsset.mockResolvedValue({ data: { id }, error: null });
    createAuthenticatedClient.mockReturnValue({
      from: (table: string) => {
        expect(table).toBe("source_assets");
        const filters: Record<string, unknown> = {};
        let deleting = false;
        const query = {
          select: () => query,
          delete: () => {
            deleting = true;
            return query;
          },
          eq: (key: string, value: unknown) => {
            filters[key] = value;
            return query;
          },
          like: (key: string, pattern: string) => {
            filters[`${key}:like`] = pattern;
            return query;
          },
          maybeSingle: async () => deleting ? deleteAsset(filters) : selectAsset(filters),
        };
        return query;
      },
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("authenticates and looks up the owner before touching storage", async () => {
    getAuthUser.mockResolvedValueOnce(null);
    expect((await request()).status).toBe(401);
    expect(createAuthenticatedClient).not.toHaveBeenCalled();
    asset.user_id = "another-owner";
    expect((await request()).status).toBe(404);
    expect(selectAsset).toHaveBeenCalledWith({ id, user_id: "owner" });
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    expect(deleteAsset).not.toHaveBeenCalled();
  });

  it.each([
    `another-owner/${file}`,
    `owner/../${file}`,
    `owner/derivatives/${file}`,
    `owner/%2e%2e/${file}`,
    `screenshots/screenshots/owner/${file}`,
  ])("refuses an unverified path: %s", async (path) => {
    asset.file_path = path;
    expect((await request()).status).toBe(409);
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    expect(deleteAsset).not.toHaveBeenCalled();
  });

  it("removes only the exact stored object, then deletes the unchanged owned row", async () => {
    asset.file_path = `screenshots/owner/${file}`;
    expect((await request()).status).toBe(200);
    expect(getSupabaseAdmin).toHaveBeenCalledWith(true);
    expect(remove).toHaveBeenCalledWith([`owner/${file}`]);
    expect(deleteAsset).toHaveBeenCalledWith({ id, user_id: "owner", file_path: asset.file_path });
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(deleteAsset.mock.invocationCallOrder[0]);
  });

  it("retains the row if storage reports a failure or throws", async () => {
    remove.mockResolvedValueOnce({ data: null, error: { message: "private provider diagnostic" } });
    remove.mockRejectedValueOnce(new Error("private provider diagnostic"));
    getSupabaseAdmin.mockImplementationOnce(() => { throw new Error("private provider diagnostic"); });
    for (let i = 0; i < 3; i++) {
      const response = await request();
      expect(response.status).toBe(502);
      expect(await response.text()).not.toContain("private provider diagnostic");
    }
    expect(deleteAsset).not.toHaveBeenCalled();
  });

  it("can retry deleting the row after storage already removed the object", async () => {
    deleteAsset.mockResolvedValueOnce({ data: null, error: { message: "private database diagnostic" } });
    remove.mockResolvedValueOnce({ data: [{ name: asset.file_path }], error: null });
    remove.mockResolvedValueOnce({ data: [], error: null });
    const response = await request();
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private database diagnostic");
    expect((await request()).status).toBe(200);
    expect(deleteAsset).toHaveBeenCalledTimes(2);
  });

  it("keeps the row when storage returns no matches and the bucket is unavailable", async () => {
    remove.mockResolvedValueOnce({ data: [], error: null });
    getBucket.mockResolvedValueOnce({ data: null, error: { message: "Bucket not found" } });
    expect((await request()).status).toBe(502);
    expect(deleteAsset).not.toHaveBeenCalled();
  });

  it("does not claim success if no row was deleted", async () => {
    deleteAsset.mockResolvedValueOnce({ data: null, error: null });
    expect((await request()).status).toBe(409);
  });

  it("deletes inline originals without contacting object storage", async () => {
    asset.file_path = "data:image/png;base64,AA==";
    expect((await request()).status).toBe(200);
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
    expect(deleteAsset).toHaveBeenCalledWith({ id, user_id: "owner", "file_path:like": "data:%" });
  });
});
