import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AutomationsPage from "@/app/automations/page";
import type { AutomationRule, AutomationRun } from "@/types/automations";

const { auth, api } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  api: {
    getAutomationRules: vi.fn(),
    createAutomationRule: vi.fn(),
    updateAutomationRule: vi.fn(),
    deleteAutomationRule: vi.fn(),
    getAutomationRuns: vi.fn(),
  },
}));

vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ usePathname: () => "/automations" , useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  supportsAutomations: true,
  ...api,
}));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const scheduleLabel = "Daily at 09:00 (Asia/Calcutta)";

const failedRun: AutomationRun = {
  id: "run-1",
  scheduled_for: "2026-11-29T03:30:00Z",
  status: "failed",
  detail: "Publisher timeout",
  started_at: "2026-11-29T03:30:05Z",
  finished_at: "2026-11-29T03:31:00Z",
};

const rule: AutomationRule = {
  id: "rule-1",
  kind: "news_briefing",
  schedule: { freq: "daily", time: "09:00", weekdays: null },
  timezone: "Asia/Calcutta",
  params: { q: "orbit", topic: null, region: null },
  enabled: true,
  created_at: "2026-11-20T04:00:00Z",
  next_run_at: "2026-11-30T03:30:00Z",
  last_run: failedRun,
};

function rulePage(items: AutomationRule[]) {
  return { items, total: items.length, page: 1 };
}

beforeEach(() => {
  auth.user = { id: "automation-owner", email: "automation-owner@example.test" };
  vi.clearAllMocks();
  api.getAutomationRules.mockResolvedValue(rulePage([]));
  api.deleteAutomationRule.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Automations workspace", () => {
  it("blocks anonymous visits without calling automation endpoints", () => {
    auth.user = null;
    render(<AutomationsPage />);
    expect(screen.getByText("Sign in to use Automations")).toBeTruthy();
    expect(api.getAutomationRules).not.toHaveBeenCalled();
  });

  it("shows the empty state and retries a failed list read", async () => {
    api.getAutomationRules.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(rulePage([rule]));
    render(<AutomationsPage />);
    expect(await screen.findByText("Couldn’t load automations.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry automations" }));
    expect(await screen.findByText(scheduleLabel)).toBeTruthy();
    expect(screen.getByText("Search: “orbit”")).toBeTruthy();
    expect(screen.getByText(/Last run:/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Automations" }).getAttribute("href")).toBe("/automations");
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
  });

  it("requires a weekday for a weekly rule and sends the exact schedule and filters", async () => {
    api.createAutomationRule.mockImplementation(async (payload: Record<string, unknown>) => ({
      ...rule,
      ...payload,
      id: "rule-new",
    }));
    render(<AutomationsPage />);
    expect(await screen.findByText("No automations yet. Create one to run briefings or alerts on a schedule.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New automation" }));

    expect(screen.getByRole("searchbox", { name: "Search text" }).getAttribute("maxlength")).toBe("160");
    fireEvent.change(screen.getByLabelText("Frequency"), { target: { value: "weekly" } });
    fireEvent.click(screen.getByRole("button", { name: "Create automation" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Choose at least one weekday for a weekly automation."
    );
    expect(api.createAutomationRule).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Thursday" }));
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "18:30" } });
    fireEvent.change(screen.getByLabelText("Search text"), { target: { value: " orbit " } });
    fireEvent.change(screen.getByLabelText("Topic"), { target: { value: " Space " } });
    fireEvent.click(screen.getByRole("radio", { name: /Topic alert/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create automation" }));

    await waitFor(() => expect(api.createAutomationRule).toHaveBeenCalledTimes(1));
    expect(api.createAutomationRule.mock.calls[0][0]).toEqual({
      kind: "topic_alert",
      schedule: { freq: "weekly", time: "18:30", weekdays: [0, 3] },
      timezone: zone,
      params: { q: "orbit", topic: "Space", region: null },
      enabled: true,
    });
    expect(await screen.findByText("Automation created.")).toBeTruthy();
    expect(await screen.findByText(`Weekly on Mon, Thu at 18:30 (${zone})`)).toBeTruthy();
    expect(screen.getByRole("button", { name: "New automation" })).toBeTruthy();
  });

  it("pauses and resumes a rule through PATCH and keeps the old state when saving fails", async () => {
    api.getAutomationRules.mockResolvedValue(rulePage([rule]));
    api.updateAutomationRule.mockImplementation(async (id: string, patch: Partial<AutomationRule>) => ({ ...rule, ...patch }));
    render(<AutomationsPage />);

    fireEvent.click(await screen.findByRole("switch", { name: "Scheduled briefing: enabled" }));
    await waitFor(() => expect(api.updateAutomationRule).toHaveBeenCalledWith("rule-1", { enabled: false }));
    expect(await screen.findByRole("switch", { name: "Scheduled briefing: paused" })).toBeTruthy();
    expect(await screen.findByText("Automation paused.")).toBeTruthy();

    api.updateAutomationRule.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("switch", { name: "Scheduled briefing: paused" }));
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Couldn’t resume this automation. Try again."
    );
    expect(screen.getByRole("switch", { name: "Scheduled briefing: paused" })).toBeTruthy();
  });

  it("deletes a rule only after the confirmation dialog", async () => {
    api.getAutomationRules.mockResolvedValue(rulePage([rule]));
    render(<AutomationsPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Delete Scheduled briefing Daily at 09:00 (Asia/Calcutta)" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(api.deleteAutomationRule).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete automation" }));
    await waitFor(() => expect(api.deleteAutomationRule).toHaveBeenCalledWith("rule-1"));
    expect(await screen.findByText("Automation deleted.")).toBeTruthy();
    expect(await screen.findByText("No automations yet. Create one to run briefings or alerts on a schedule.")).toBeTruthy();
  });

  it("fetches run history lazily and reports run status and detail", async () => {
    api.getAutomationRules.mockResolvedValue(rulePage([rule]));
    api.getAutomationRuns.mockResolvedValue({ items: [failedRun], total: 1, page: 1 });
    render(<AutomationsPage />);

    await screen.findByText(scheduleLabel);
    expect(api.getAutomationRuns).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Run history" }));

    expect(await screen.findByText("Publisher timeout")).toBeTruthy();
    expect(api.getAutomationRuns).toHaveBeenCalledWith("rule-1", 1, expect.anything());
    expect(screen.getByRole("list", { name: "Runs" })).toBeTruthy();
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
  });
});
