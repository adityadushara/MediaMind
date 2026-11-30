import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/dashboard/page";
import HomePage from "@/app/page";

const { auth, getLibraryItems, getLibraryStats, getProcessingJobs, push, replace } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false, openAuthModal: vi.fn() },
  getLibraryItems: vi.fn(),
  getLibraryStats: vi.fn(),
  getProcessingJobs: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push, replace }),
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/api")>(),
  getLibraryItems, getLibraryStats, getProcessingJobs,
}));

const totals = {
  total: 42,
  by_status: { want_to_consume: 32, consuming: 7, completed: 3, on_hold: 0, dropped: 0 },
  needs_review: 2,
  unverified: 0,
};

beforeEach(() => {
  vi.resetAllMocks();
  auth.user = { id: "account-a", email: "a@example.test" };
  auth.isLoading = false;
  getLibraryItems.mockResolvedValue({ items: [] });
  getLibraryStats.mockResolvedValue(totals);
  getProcessingJobs.mockResolvedValue([]);
});

describe("dashboard entry points and real overview data", () => {
  it("keeps the legacy root working for a signed-in account", () => {
    render(<HomePage />);
    expect(replace).toHaveBeenCalledWith("/dashboard");
  });

  it("protects direct dashboard visits without fetching private data", () => {
    auth.user = null;
    render(<DashboardPage />);
    expect(screen.getByText("Authentication Required")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign In to Your Account" }));
    expect(auth.openAuthModal).toHaveBeenCalledWith("signin");
    expect(getLibraryItems).not.toHaveBeenCalled();
    expect(getLibraryStats).not.toHaveBeenCalled();
    expect(getProcessingJobs).not.toHaveBeenCalled();
  });

  it("uses the whole-library total when activity is empty and sends Enter to full search", async () => {
    render(<DashboardPage />);
    const totalsRegion = await screen.findByRole("region", { name: "Library at a glance" });
    expect(within(totalsRegion).getByText("42")).toBeTruthy();
    expect(screen.getByText("Start with a screenshot")).toBeTruthy();
    expect(getLibraryItems).toHaveBeenCalledWith({ limit: 10 }, { fresh: true });

    const input = screen.getByRole("searchbox", { name: "Filter recent items" });
    fireEvent.change(input, { target: { value: "test & more" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(push).toHaveBeenCalledWith("/library?search=test+%26+more");
  });

  it("shows a stats error rather than inventing totals and retries without reloading activity", async () => {
    getLibraryStats.mockRejectedValueOnce(new Error("offline"));
    render(<DashboardPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t load library totals");
    expect(screen.queryByText("Saved items")).toBeNull();
    expect(screen.getByText("Start with a screenshot")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry library totals" }));
    expect(await screen.findByText("42")).toBeTruthy();
    expect(getLibraryItems).toHaveBeenCalledTimes(1);
  });

  it("reports a waiting screenshot as queued rather than already being read", async () => {
    getProcessingJobs.mockResolvedValue([{ id: "waiting", status: "awaiting_identification" }]);
    render(<DashboardPage />);
    expect(await screen.findByText("1 screenshot queued")).toBeTruthy();
    expect(screen.getByText("Waiting for the processing worker.")).toBeTruthy();
    expect(screen.queryByText(/AI is identifying/)).toBeNull();
  });
});
