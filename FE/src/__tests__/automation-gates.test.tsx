import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AutomationsPage from "@/app/automations/page";
import SettingsPage from "@/app/settings/page";
import { Header } from "@/components/layout/Header";

const { auth, api } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, isLoading: false },
  api: { getAutomationRules: vi.fn(), getSettings: vi.fn(), getNotifications: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ ...auth, signOut: vi.fn(), openAuthModal: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/automations" , useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/api", async (original) => ({
  ...await original<typeof import("@/lib/api")>(),
  supportsAutomations: false,
  ...api,
}));

const fallback = "Automations requires the FastAPI runtime.";

beforeEach(() => {
  auth.user = { id: "gate-owner", email: "gate-owner@example.test" };
  vi.clearAllMocks();
});

describe("Automations runtime gate", () => {
  it("replaces the automations workspace with the FastAPI fallback", () => {
    render(<AutomationsPage />);
    expect(screen.getByText(fallback)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New automation" })).toBeNull();
    expect(api.getAutomationRules).not.toHaveBeenCalled();
  });

  it("replaces the settings workspace with the FastAPI fallback", () => {
    render(<SettingsPage />);
    expect(screen.getByText(fallback)).toBeTruthy();
    expect(screen.queryByRole("switch", { name: "Scheduled briefings" })).toBeNull();
    expect(api.getSettings).not.toHaveBeenCalled();
  });

  it("does not render the notification bell without the runtime", () => {
    render(<Header />);
    expect(screen.queryByRole("button", { name: /Notifications/ })).toBeNull();
    expect(api.getNotifications).not.toHaveBeenCalled();
  });
});
