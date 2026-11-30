import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import IntelligencePage from "@/app/intelligence/page";

const { auth, analyze, search } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  analyze: vi.fn(),
  search: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/intelligence",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  supportsIntelligence: true,
  analyzeLibrary: analyze,
  getLibraryItems: search,
}));

const response = {
  mode: "ask", status: "answered", method: "library", limitations: "No Gemini request was made.",
  points: [{ text: "Saved record excerpt.", item_ids: ["one", "forged"] }],
  citations: [{ item_id: "one", title: "First saved item", creator: null, content_type: "book" }],
};

beforeEach(() => {
  auth.user = { id: "owner", email: "owner@example.test" };
  vi.resetAllMocks();
  analyze.mockResolvedValue(response);
  search.mockImplementation(({ verification_status }) => Promise.resolve({
    items: verification_status === "verified" ? [
      { id: "one", title: "First saved item", creator: null, content_type: "book" },
      { id: "two", title: "Second saved item", creator: null, content_type: "course" },
    ] : [],
  }));
});

describe("Intelligence workspace", () => {
  it("blocks anonymous access to analysis and item selection", () => {
    auth.user = null;
    render(<IntelligencePage />);
    expect(screen.getByText("Authentication Required")).toBeTruthy();
    expect(search).not.toHaveBeenCalled();
    expect(analyze).not.toHaveBeenCalled();
  });

  it("uses local evidence by default and links only server-supplied sources", async () => {
    render(<IntelligencePage />);
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "What did I save about astronomy?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask your library" }));
    expect(await screen.findByText("Saved record excerpt.")).toBeTruthy();
    expect(analyze).toHaveBeenCalledWith({ mode: "ask", question: "What did I save about astronomy?", use_gemini: false });
    expect(screen.getByRole("link", { name: "First saved item" }).getAttribute("href")).toBe("/library/one");
    expect(document.querySelector('a[href="/library/forged"]')).toBeNull();
  });

  it("compares two selected records and resets external-provider consent after a run", async () => {
    render(<IntelligencePage />);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    fireEvent.click(await screen.findByRole("button", { name: /First saved item/ }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Compare items" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Second saved item/ }));
    const consent = screen.getByRole<HTMLInputElement>("checkbox", { name: "Use Gemini for this request" });
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole("button", { name: "Compare items" }));
    expect(await screen.findByText("Saved record excerpt.")).toBeTruthy();
    expect(analyze).toHaveBeenCalledWith({ mode: "compare", item_ids: ["one", "two"], use_gemini: true });
    expect(consent.checked).toBe(false);
  });
});
