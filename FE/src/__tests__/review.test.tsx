import { describe, it, expect, vi } from "vitest";

const mockRedirect = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (target: string) => mockRedirect(target),
}));

describe("Legacy review route", () => {
  it("sends the old review URL to the library", async () => {
    const { default: ReviewPage } = await import("@/app/review/page");
    ReviewPage();
    expect(mockRedirect).toHaveBeenCalledWith("/library");
  });
});
