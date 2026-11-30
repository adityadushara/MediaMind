import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SettingsPage from "@/app/settings/page";
import type { SettingsResponse } from "@/types/automations";

const { auth, api } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  api: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    deleteAllNewsBriefings: vi.fn(),
    clearCachedNewsArticles: vi.fn(),
    clearNotifications: vi.fn(),
  },
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ usePathname: () => "/settings" , useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  supportsAutomations: true,
  ...api,
}));

const settings: SettingsResponse = {
  preferences: { notifications: { briefings: true, topic_alerts: false } },
};

beforeEach(() => {
  auth.user = { id: "settings-owner", email: "settings-owner@example.test" };
  vi.clearAllMocks();
  api.getSettings.mockResolvedValue(settings);
  api.updateSettings.mockResolvedValue(settings);
  api.deleteAllNewsBriefings.mockResolvedValue({ deleted: 3 });
  api.clearCachedNewsArticles.mockResolvedValue({ deleted: 5 });
  api.clearNotifications.mockResolvedValue({ deleted: 1 });
});

describe("Settings workspace", () => {
  it("shows the signed-in email and loaded notification preferences", async () => {
    render(<SettingsPage />);
    const account = await screen.findByRole("region", { name: "Account" });
    expect(within(account).getByText("settings-owner@example.test")).toBeTruthy();
    const briefings = await screen.findByRole("switch", { name: "Scheduled briefings" });
    expect(briefings.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("switch", { name: "Topic alerts" }).getAttribute("aria-checked")).toBe("false");
    expect(api.getSettings).toHaveBeenCalledTimes(1);
  });

  it("saves a toggle immediately with the full preferences and reverts when saving fails", async () => {
    let resolveUpdate: (value: SettingsResponse) => void = () => {};
    api.updateSettings.mockImplementationOnce(() => new Promise<SettingsResponse>((resolve) => {
      resolveUpdate = resolve;
    }));
    render(<SettingsPage />);
    const briefings = await screen.findByRole("switch", { name: "Scheduled briefings" });

    fireEvent.click(briefings);
    expect(briefings.getAttribute("aria-checked")).toBe("false");
    expect(api.updateSettings).toHaveBeenCalledWith({ notifications: { briefings: false, topic_alerts: false } });

    await act(async () => {
      resolveUpdate({ preferences: { notifications: { briefings: false, topic_alerts: false } } });
    });
    expect(await screen.findByText("Preferences saved.")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Scheduled briefings" }).getAttribute("aria-checked")).toBe("false");

    api.updateSettings.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("switch", { name: "Scheduled briefings" }));
    expect(screen.getByRole("switch", { name: "Scheduled briefings" }).getAttribute("aria-checked")).toBe("true");
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Couldn’t save your notification preferences. Try again."
    );
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Scheduled briefings" }).getAttribute("aria-checked")).toBe("false")
    );
  });

  it("deletes briefings only after confirmation and reports the count", async () => {
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete all briefings" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(api.deleteAllNewsBriefings).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete briefings" }));
    await waitFor(() => expect(api.deleteAllNewsBriefings).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Deleted 3 briefings.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("clears cached articles with or without saved articles", async () => {
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Clear cached articles" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Include saved articles" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear articles" }));

    await waitFor(() => expect(api.clearCachedNewsArticles).toHaveBeenCalledWith(true));
    expect(await screen.findByText("Deleted 5 cached articles.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear cached articles" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.clearCachedNewsArticles).toHaveBeenCalledTimes(1);
  });

  it("clears notifications through the collection endpoint and singularises counts", async () => {
    render(<SettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Clear notifications" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear all notifications" }));

    await waitFor(() => expect(api.clearNotifications).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Deleted 1 notification.")).toBeTruthy();
  });

  it("retries a failed settings read without dropping the data controls", async () => {
    api.getSettings.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(settings);
    render(<SettingsPage />);
    expect(await screen.findByText("Couldn’t load your settings.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete all briefings" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry settings" }));
    expect(await screen.findByRole("switch", { name: "Scheduled briefings" })).toBeTruthy();
  });
});
