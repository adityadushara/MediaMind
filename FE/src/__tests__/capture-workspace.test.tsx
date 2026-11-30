import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CapturePage from "@/app/capture/page";

const { auth, create, push } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  create: vi.fn(),
  push: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ usePathname: () => "/capture", useRouter: () => ({ push }) }));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  createLibraryItem: create,
}));

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "owner", email: "owner@example.test" };
});

describe("capture workspace", () => {
  it("requires authentication and uses the existing screenshot uploader", () => {
    auth.user = null;
    const { rerender } = render(<CapturePage />);
    expect(screen.getByText("Authentication Required")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save note" })).toBeNull();
    auth.user = { id: "owner", email: "owner@example.test" };
    rerender(<CapturePage />);
    fireEvent.click(screen.getByRole("button", { name: "Add screenshots" }));
    expect(screen.getByRole("dialog", { name: "Add Screenshot to Library" })).toBeTruthy();
  });

  it("preserves the exact text on error and opens the saved item on success", async () => {
    create.mockRejectedValueOnce(new Error("temporary")).mockResolvedValueOnce({ id: "note-id" });
    render(<CapturePage />);
    const title = screen.getByLabelText("Title");
    const input = screen.getByLabelText<HTMLTextAreaElement>("Note");
    const text = "  A line\n  Another line  ";
    fireEvent.change(title, { target: { value: "  Private note  " } });
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Your text is still here");
    expect(input.value).toBe(text);
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await screen.findByRole("button", { name: "Saving…" });
    expect(create).toHaveBeenLastCalledWith({ title: "Private note", content_type: "other", subcategory: "Text note", overview: text });
    expect(push).toHaveBeenCalledWith("/library/note-id");
  });
});
