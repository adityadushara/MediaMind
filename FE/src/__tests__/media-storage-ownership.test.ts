// @vitest-environment node

import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/assets/media/[id]/route";

const { database, download } = vi.hoisted(() => ({ database: vi.fn(), download: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ verifyAccessToken: async () => ({ id: "owner" }) }));
vi.mock("@/lib/server/supabaseAdmin", () => ({
  createAuthenticatedClient: database,
  getSupabaseAdmin: () => ({ storage: { from: () => ({ download }) } }),
}));

describe("media storage ownership", () => {
  it("only serves a stored HTML snapshot as an attachment", async () => {
    const asset = { select: () => asset, eq: () => asset, maybeSingle: async () => ({
      data: { file_path: "owner/snapshot.html", mime_type: "text/html" },
    }) };
    database.mockReturnValue({ from: () => asset });
    download.mockResolvedValue({ data: new Blob(["<html>Stored original</html>"]), error: null });

    const response = await GET(
      new NextRequest("http://localhost/api/v1/assets/media/source", { headers: { Authorization: "Bearer fixture" } }),
      { params: Promise.resolve({ id: "source" }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(response.headers.get("Content-Disposition")).toBe("attachment");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await response.text()).toBe("<html>Stored original</html>");
    download.mockClear();
  });

  it.each(["foreign/derivatives/foreign.jpg", "derivatives/legacy.jpg", "owner/../foreign.jpg"])(
    "denies a crop reference outside the authenticated user's derivative namespace: %s",
    async (storagePath) => {
      const asset = { select: () => asset, eq: () => asset, maybeSingle: async () => ({
        data: { file_path: "owner/original.png", mime_type: "image/png" },
      }) };
      const crop = { select: () => crop, eq: () => crop, order: () => crop, limit: async () => ({
        data: [{ storage_path: storagePath }],
      }) };
      database.mockReturnValue({ from: (table: string) => table === "source_assets" ? asset : crop });
      const response = await GET(
        new NextRequest("http://localhost/api/v1/assets/media/source?kind=crop", {
          headers: { Authorization: "Bearer fixture" },
        }),
        { params: Promise.resolve({ id: "source" }) },
      );
      expect(response.status).toBe(404);
      expect(download).not.toHaveBeenCalled();
    },
  );
});
