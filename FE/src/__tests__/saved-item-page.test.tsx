import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SavedItemPage from "@/app/library/[id]/page";
import { ApiResponseError } from "@/lib/api";

const { auth, load, verify } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  load: vi.fn(),
  verify: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "saved-item-id" }),
  usePathname: () => "/library/saved-item-id",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  getLibraryItemDetail: load,
  verifyLibraryItem: verify,
}));

const timestamp = "2026-01-01T12:00:00Z";
const item = {
  id: "saved-item-id",
  title: "Saved book fixture",
  content_type: "book",
  consumption_status: "want_to_consume",
  verification_status: "needs_review",
  created_at: timestamp,
  updated_at: timestamp,
  sources: [{
    id: "source-id", file_name: "original.png", signed_url: "/api/v1/assets/media/source-id",
    mime_type: "image/png",
    image_width: 200, image_height: 300, sha256_hash: "fixture-sha", created_at: timestamp,
  }],
  processing_history: [{
    id: "run-id", source_asset_id: "source-id", status: "failed", ai_model_name: "fixture-model",
    prompt_version: "fixture-v2", created_at: timestamp,
  }],
};

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "owner", email: "owner@example.test" };
  load.mockResolvedValue(item);
  verify.mockResolvedValue({ ...item, verification_status: "verified" });
});

describe("private saved-item route", () => {
  it("does not request item data before authentication", () => {
    auth.user = null;
    render(<SavedItemPage />);
    expect(screen.getByText("Authentication Required")).toBeTruthy();
    expect(load).not.toHaveBeenCalled();
  });

  it("shows real evidence and runs, then keeps them after verification", async () => {
    render(<SavedItemPage />);
    expect(await screen.findByRole("heading", { name: "Saved book fixture" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inspect original original.png" })).toBeTruthy();
    expect(screen.getByText("fixture-sha")).toBeTruthy();
    expect(screen.getByText(/fixture-model.*Prompt fixture-v2/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Edit metadata" }).getAttribute("href")).toBe("/library?edit=saved-item-id");
    fireEvent.click(screen.getByRole("button", { name: "Confirm as verified" }));
    expect(await screen.findByText("Verified by you")).toBeTruthy();
    expect(screen.getByText("fixture-sha")).toBeTruthy();
    expect(verify).toHaveBeenCalledWith("saved-item-id");
  });

  it("shows the same missing state for a missing or inaccessible item", async () => {
    load.mockRejectedValue(new ApiResponseError(404, "Not found"));
    render(<SavedItemPage />);
    expect(await screen.findByRole("heading", { name: "Saved item not found" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Original screenshots" })).toBeNull();
  });

  it("offers an attachment download without rendering captured HTML as an image", async () => {
    load.mockResolvedValue({
      ...item,
      sources: [{ ...item.sources[0], mime_type: "text/html", file_name: "snapshot.html", signed_url: null }],
    });
    render(<SavedItemPage />);
    expect(await screen.findByRole("heading", { name: "Original sources" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download original" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "snapshot.html" })).toBeNull();
  });

  it("retries a transient failure rather than marking the item missing", async () => {
    load.mockRejectedValueOnce(new ApiResponseError(500, "Failure"));
    render(<SavedItemPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t load");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Saved book fixture" })).toBeTruthy();
  });
});
