import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import LibraryPage from "@/app/library/page";
import type { LibraryItem, LibraryItemListResponse } from "@/types";

const { auth, route, list, detail, remove } = vi.hoisted(() => ({
  auth: { user: { id: "first-owner", email: "first@example.test" }, isLoading: false },
  route: { query: "" },
  list: vi.fn(),
  detail: vi.fn(),
  remove: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/library",
  useSearchParams: () => new URLSearchParams(route.query),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  getLibraryItems: list,
  getLibraryItemDetail: detail,
  getSubcategories: async () => [],
  deleteLibraryItem: remove,
}));

const stamp = "2026-01-01T00:00:00Z";
const item = (index: number) => ({
  id: String(index), title: "Fixture " + index, content_type: "book",
  consumption_status: "want_to_consume", verification_status: "manual_entry",
  created_at: stamp, updated_at: stamp,
}) as LibraryItem;
const first = Array.from({ length: 20 }, (_, i) => item(i + 1));
const firstPage = { total: 21, items: first };
const secondPage = { total: 21, items: [item(21)] };

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "first-owner", email: "first@example.test" };
  route.query = "";
  list.mockImplementation(async ({ offset }) => offset === 0 ? firstPage : secondPage);
});

it("uses total and offset for the same result set in grid and list views", async () => {
  render(<LibraryPage />);
  expect(await screen.findByText("Showing 1–20 of 21")).toBeTruthy();
  let controls = within(screen.getByRole("navigation", { name: "Library pagination" }));
  expect((controls.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(controls.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("Showing 21–21 of 21")).toBeTruthy();
  expect(list.mock.lastCall?.[0]).toMatchObject({ limit: 20, offset: 20 });
  expect(screen.queryByText("Fixture 1")).toBeNull();
  expect(screen.getByText("Fixture 21")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "List view" }));
  expect(screen.getByText("Page 2 of 2")).toBeTruthy();
  expect(screen.getByText("Fixture 21")).toBeTruthy();
  expect(list).toHaveBeenCalledTimes(2);
  controls = within(screen.getByRole("navigation", { name: "Library pagination" }));
  expect((controls.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(controls.getByRole("button", { name: "Previous" }));
  expect(await screen.findByText("Showing 1–20 of 21")).toBeTruthy();
});

it("resets to page one for a format, sort direction, or trimmed search change", async () => {
  render(<LibraryPage />);
  const next = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Showing 21–21 of 21");
  };
  await next();
  fireEvent.click(screen.getByRole("button", { name: "Books" }));
  await screen.findByText("Showing 1–20 of 21");
  expect(list.mock.lastCall?.[0]).toMatchObject({ content_type: "book", offset: 0 });
  await next();
  fireEvent.click(screen.getByRole("button", { name: "Sort descending" }));
  await screen.findByText("Showing 1–20 of 21");
  expect(list.mock.lastCall?.[0]).toMatchObject({ sort_order: "asc", offset: 0 });
  await next();
  list.mockResolvedValueOnce({ total: 1, items: [item(21)] });
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  note term  " } });
  expect(await screen.findByText("Showing 1–1 of 1")).toBeTruthy();
  expect(list.mock.lastCall?.[0]).toMatchObject({ search: "note term", offset: 0 });
});

it("re-fetches the last available page after deleting its only row", async () => {
  remove.mockResolvedValue(undefined);
  render(<LibraryPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Next" }));
  await screen.findByText("Showing 21–21 of 21");
  list.mockResolvedValueOnce({ total: 20, items: [] })
    .mockResolvedValueOnce({ total: 20, items: first });
  fireEvent.click(screen.getByTitle("Remove from library"));
  fireEvent.click(screen.getByRole("button", { name: "Remove Item" }));
  expect(await screen.findByText("Showing 1–20 of 20")).toBeTruthy();
  expect(remove).toHaveBeenCalledWith("21");
  expect(list.mock.calls.slice(-2).map(([params]) => params.offset)).toEqual([20, 0]);
});

it("keeps an inspect deep link independent of the current list and discards another account's late result", async () => {
  route.query = "inspect=21&search=fixture";
  let resolveFirst!: (result: LibraryItemListResponse) => void;
  list.mockReturnValueOnce(new Promise<LibraryItemListResponse>((resolve) => { resolveFirst = resolve; }))
    .mockResolvedValueOnce({ total: 0, items: [] });
  detail.mockResolvedValueOnce({ ...item(21), sources: [], processing_history: [] })
    .mockRejectedValueOnce(new Error("Missing"));
  const view = render(<LibraryPage />);
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(detail).toHaveBeenCalledWith("21");
  expect(list.mock.calls[0][0]).toMatchObject({ search: "fixture", offset: 0 });

  auth.user = { id: "second-owner", email: "second@example.test" };
  view.rerender(<LibraryPage />);
  await screen.findByText("Nothing matches these filters");
  await act(async () => resolveFirst(firstPage));
  expect(screen.queryByText("Fixture 1")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});
