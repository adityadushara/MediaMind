import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { AuthModal } from "@/components/auth/AuthModal";
import { AuthProvider } from "@/context/AuthContext";
import { setCachedAccessToken } from "@/lib/api";

const { auth, router, getSearchParams } = vi.hoisted(() => ({
  auth: {
    getSession: vi.fn(),
    onAuthStateChange: vi.fn(),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
  },
  router: { replace: vi.fn() },
  getSearchParams: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({ supabase: { auth }, isSupabaseConfigured: true }));
vi.mock("@/lib/api", () => ({ setCachedAccessToken: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useSearchParams: getSearchParams }));

function submitAuth(mode: "signup" | "signin") {
  if (mode === "signup") {
    fireEvent.change(screen.getByPlaceholderText("Jane Doe"), { target: { value: "Jane Doe" } });
  }
  fireEvent.change(screen.getByPlaceholderText("name@example.com"), { target: { value: "jane@example.com" } });
  const password = screen.getByPlaceholderText("••••••••");
  fireEvent.change(password, { target: { value: "password123" } });
  fireEvent.submit(password.closest("form")!);
  return password as HTMLInputElement;
}

describe("email confirmation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    getSearchParams.mockReturnValue(new URLSearchParams("redirect=/library"));
  });

  it("keeps the modal open and the protected library locked after signup without a session", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: "pending-user" }, session: null }, error: null });
    await act(async () => {
      render(
        <AuthProvider>
          <AuthGuard featureName="the library">Private library content</AuthGuard>
          <AuthModal />
        </AuthProvider>
      );
    });

    fireEvent.click(screen.getByText("Create a Free Account"));
    await act(async () => {
      submitAuth("signup");
    });

    const notice = screen.getByText(/Check your email.*then sign in/);
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(screen.getByRole("dialog").contains(notice)).toBe(true);
    expect((screen.getByPlaceholderText("••••••••") as HTMLInputElement).value).toBe("");
    expect(screen.queryByText("Private library content")).toBeNull();
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(setCachedAccessToken).not.toHaveBeenCalledWith(expect.any(String));
  }, 10000);

  it("shows pending signup on the login page without redirecting or attempting a login", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: "pending-user" }, session: null }, error: null });
    getSearchParams.mockReturnValue(new URLSearchParams("mode=signup&redirect=/library"));
    render(<AuthProvider><LoginPage /></AuthProvider>);
    const password = submitAuth("signup");

    expect((await screen.findByRole("status")).textContent).toMatch(/Check your email/);
    expect(password.value).toBe("");
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("shows the guidance for Supabase's unconfirmed code and redirects only when a session arrives", async () => {
    auth.signInWithPassword.mockResolvedValueOnce({ data: { session: null }, error: {
      code: "email_not_confirmed",
      message: "Provider's localized message",
    } });
    render(<AuthProvider><LoginPage /></AuthProvider>);
    submitAuth("signin");
    expect((await screen.findByRole("status")).textContent).toMatch(/Check your email/);
    expect(router.replace).not.toHaveBeenCalled();

    auth.signInWithPassword.mockImplementationOnce(async () => {
      const session = { user: { id: "confirmed-user" }, access_token: "test-token" };
      auth.onAuthStateChange.mock.calls[0][0]("SIGNED_IN", session);
      return { data: { session }, error: null };
    });
    submitAuth("signin");
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/library"));
    expect(setCachedAccessToken).toHaveBeenCalledWith("test-token", "confirmed-user");
  });

  it("reports unrelated sign-in errors without suggesting email confirmation", async () => {
    auth.signInWithPassword.mockResolvedValue({ data: { session: null }, error: {
      code: "invalid_credentials",
      message: "Invalid login credentials",
    } });
    render(<AuthProvider><LoginPage /></AuthProvider>);
    submitAuth("signin");

    expect((await screen.findByRole("alert")).textContent).toBe("Invalid login credentials");
    expect(screen.queryByRole("status")).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("recognizes the legacy GoTrue confirmation response without an error code", async () => {
    auth.signInWithPassword.mockResolvedValue({
      data: { session: null }, error: { message: "Email not confirmed" },
    });
    render(<AuthProvider><LoginPage /></AuthProvider>);
    submitAuth("signin");

    expect((await screen.findByRole("status")).textContent).toMatch(/Check your email/);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
