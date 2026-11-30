import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Header } from "@/components/layout/Header";
import type { NotificationPage } from "@/types/automations";

const { auth, api } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  api: {
    getNotifications: vi.fn(),
    markNotificationRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
  },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ ...auth, signOut: vi.fn(), openAuthModal: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" , useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  supportsAutomations: true,
  ...api,
}));

const inbox: NotificationPage = {
  items: [
    {
      id: "n1",
      title: "Briefing ready",
      body: "Your 09:00 briefing is ready.",
      kind: "briefing",
      created_at: "2026-11-29T03:30:00Z",
      read_at: null,
    },
    {
      id: "n2",
      title: "Topic alert",
      body: "3 new articles match your alert.",
      kind: "topic_alert",
      created_at: "2026-11-28T03:30:00Z",
      read_at: "2026-11-28T04:00:00Z",
    },
  ],
  total: 2,
  page: 1,
  unread_count: 2,
};

beforeEach(() => {
  auth.user = { id: "notification-owner", email: "notification-owner@example.test" };
  vi.clearAllMocks();
  api.getNotifications.mockResolvedValue(inbox);
  api.markNotificationRead.mockResolvedValue(undefined);
  api.markAllNotificationsRead.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Notification bell", () => {
  it("stays hidden for signed-out visitors", () => {
    auth.user = null;
    render(<Header />);
    expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
    expect(api.getNotifications).not.toHaveBeenCalled();
  });

  it("shows the unread badge and marks a single notification read", async () => {
    render(<Header />);
    const bell = await screen.findByRole("button", { name: "Notifications (2 unread)" });
    fireEvent.click(bell);

    const panel = screen.getByRole("region", { name: "Notifications" });
    expect(within(panel).getByText("Briefing ready")).toBeTruthy();
    expect(within(panel).getByText(/Unread\./)).toBeTruthy();
    expect(within(panel).getByText("topic_alert")).toBeTruthy();
    expect(within(panel).getByTitle(new Date(inbox.items[0].created_at).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }))).toBeTruthy();

    fireEvent.click(within(panel).getByRole("button", { name: /Briefing ready/ }));
    await waitFor(() => expect(api.markNotificationRead).toHaveBeenCalledWith("n1"));
    expect(await screen.findByRole("button", { name: "Notifications (1 unread)" })).toBeTruthy();
    expect(within(panel).queryByText(/Unread\./)).toBeNull();
  });

  it("marks every notification read and disables the action when none are unread", async () => {
    render(<Header />);
    fireEvent.click(await screen.findByRole("button", { name: "Notifications (2 unread)" }));
    const panel = screen.getByRole("region", { name: "Notifications" });
    fireEvent.click(within(panel).getByRole("button", { name: "Mark all read" }));

    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeTruthy();
    expect(within(panel).getByRole<HTMLButtonElement>("button", { name: "Mark all read" }).disabled).toBe(true);
    expect(within(panel).queryByText(/Unread\./)).toBeNull();
  });

  it("polls every 60 seconds and stops on unmount", async () => {
    vi.useFakeTimers();
    api.getNotifications.mockResolvedValue({ items: [], total: 0, page: 1, unread_count: 0 });
    const { unmount } = render(<Header />);

    await act(async () => { await Promise.resolve(); });
    expect(api.getNotifications).toHaveBeenCalledTimes(1);

    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(api.getNotifications).toHaveBeenCalledTimes(2);

    unmount();
    await act(async () => { vi.advanceTimersByTime(180_000); });
    expect(api.getNotifications).toHaveBeenCalledTimes(2);
  });

  it("shows the empty state and a retryable error", async () => {
    api.getNotifications
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ items: [], total: 0, page: 1, unread_count: 0 });
    render(<Header />);
    fireEvent.click(await screen.findByRole("button", { name: "Notifications" }));
    const panel = screen.getByRole("region", { name: "Notifications" });
    expect(within(panel).getByRole("alert")).toHaveProperty("textContent", "Couldn’t load notifications.");

    fireEvent.click(within(panel).getByRole("button", { name: "Retry" }));
    expect(await within(panel).findByText("No notifications yet.")).toBeTruthy();
  });
});
