import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/v1/rag/ask/route";
import { AskLibraryModal } from "@/components/dashboard/AskLibraryModal";
import { askLibrary } from "@/lib/api";
import { createAuthenticatedClient } from "@/lib/server/supabaseAdmin";

vi.mock("@/lib/api", () => ({ askLibrary: vi.fn(), createLibraryItem: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ getAuthUser: () => ({ id: "owner", token: "test-token" }) }));
vi.mock("@/lib/server/supabaseAdmin", () => ({ createAuthenticatedClient: vi.fn() }));
vi.mock("@/lib/server/geminiModels", () => ({
  getConfiguredModel: () => "test-model",
  createGeminiClient: () => { throw new Error("Gemini unavailable"); },
}));

describe("Ask Library fallback", () => {
  it("returns plain text and keeps the direct URL on the matching citation", async () => {
    const directUrl = "https://example.com/deep-work";
    const from = vi.fn((table: string) => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => ({
              data: table === "library_items" ? [{
                id: "deep-work", title: "Deep Work", creator: "Cal Newport",
                content_type: "book", subcategory: "Productivity", direct_url: directUrl,
              }] : [],
              error: null,
            }),
          }),
        }),
      }),
    }));
    vi.mocked(createAuthenticatedClient).mockImplementation(() => (
      { from } as unknown as ReturnType<typeof createAuthenticatedClient>
    ));

    const response = await POST(new NextRequest("http://localhost/api/v1/rag/ask", {
      method: "POST",
      body: JSON.stringify({ query: "Deep Work" }),
    }));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.model_name).toBe("keyword-fallback");
    expect(body.answer).toBe(
      "Here are the most relevant matches from your library:\n\n• Deep Work by Cal Newport (book · Productivity)"
    );
    expect(body.matched_items).toMatchObject([{ title: "Deep Work", direct_url: directUrl }]);
  });

  it("renders answer text safely and keeps only valid HTTP(S) citation links", async () => {
    const answer = "Here are the most relevant matches from your library:\n\n• <b>Deep Work</b>";
    vi.mocked(askLibrary).mockResolvedValueOnce({
      answer,
      matched_items: [
        { id: "one", title: "Deep Work", content_type: "book", direct_url: "https://example.com/deep-work" },
        { id: "two", title: "Unsafe citation", content_type: "book", direct_url: "data:text/html,ignored" },
      ],
    } as Awaited<ReturnType<typeof askLibrary>>);
    const { container } = render(<AskLibraryModal isOpen onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /books on habits/ }));

    const link = await screen.findByRole("link", { name: "Open Direct Link" });
    expect(link.getAttribute("href")).toBe("https://example.com/deep-work");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Unsafe citation" })).toBeDefined();
    const answerParagraph = screen.getByText(/most relevant matches/i);
    expect(answerParagraph.textContent).toBe(answer);
    expect(container.querySelector("b")).toBeNull();
  });
});
