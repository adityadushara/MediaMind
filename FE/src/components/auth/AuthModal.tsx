"use client";

import React, { useState, useId } from "react";
import { useAuth } from "@/context/AuthContext";
import { ModalShell } from "@/components/ui/ConfirmModal";
import {
  X,
  Mail,
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Loader2,
  BookMarked,
} from "lucide-react";

export function AuthModal() {
  const fieldId = useId();
  const {
    isAuthModalOpen,
    closeAuthModal,
    authModalMode,
    openAuthModal,
    signIn,
    signUp,
    isConfigured,
  } = useAuth();

  const [mode, setMode] = useState<"signin" | "signup">(authModalMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  // Sync mode with context on change during render
  const [prevAuthModalMode, setPrevAuthModalMode] = useState(authModalMode);
  if (authModalMode !== prevAuthModalMode) {
    setPrevAuthModalMode(authModalMode);
    setMode(authModalMode);
    setErrorMessage(null);
    setConfirmationMessage(null);
  }

  if (!isAuthModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setConfirmationMessage(null);

    if (mode === "signup" && !displayName.trim()) {
      setErrorMessage("Please enter your full name.");
      return;
    }
    if (!email.trim()) {
      setErrorMessage("Please enter your email address.");
      return;
    }
    if (!password) {
      setErrorMessage("Please enter your password.");
      return;
    }
    if (mode === "signup" && password.length < 6) {
      setErrorMessage("Password must be at least 6 characters long.");
      return;
    }

    setIsSubmitting(true);

    try {
      const result = mode === "signin"
        ? await signIn(email, password)
        : await signUp(email, password, displayName);

      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }

      setPassword("");
      setShowPassword(false);
      if (result.status === "confirmation_pending") {
        setConfirmationMessage(result.message);
        return;
      }

      setEmail("");
      setDisplayName("");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalShell labelledBy={`${fieldId}-title`} className="max-w-md" onClose={closeAuthModal}>
      <div>
        <div className="relative px-5 pt-6 sm:px-7 sm:pt-7">
          <button
            type="button"
            onClick={closeAuthModal}
            className="absolute right-4 top-4 grid size-10 place-items-center rounded-xl text-stone-600 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="mb-2 flex items-start gap-3 pr-9">
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <h2 id={`${fieldId}-title`} className="text-2xl font-semibold tracking-tight text-stone-900">
                {mode === "signin" ? "Welcome Back" : "Create Account"}
              </h2>
              <p className="mt-1 text-sm leading-snug text-stone-600">
                {mode === "signin"
                  ? "Sign in to access your verified media library"
                  : "Organize books, movies, videos & courses with AI"}
              </p>
            </div>
          </div>

          {/* Mode Switch Tabs */}
          <div className="mt-5 flex rounded-xl border border-stone-200 bg-stone-50 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                openAuthModal("signin");
                setErrorMessage(null);
                setConfirmationMessage(null);
              }}
              aria-pressed={mode === "signin"}
              disabled={isSubmitting}
              className={`flex-1 min-h-10 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-60 ${
                mode === "signin"
                  ? "bg-white text-amber-800 shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                openAuthModal("signup");
                setErrorMessage(null);
                setConfirmationMessage(null);
              }}
              aria-pressed={mode === "signup"}
              disabled={isSubmitting}
              className={`flex-1 min-h-10 rounded-lg text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-amber-600 disabled:opacity-60 ${
                mode === "signup"
                  ? "bg-white text-amber-800 shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              Sign Up
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="space-y-4 px-5 pb-6 pt-5 sm:px-7 sm:pb-7">
          {/* Supabase Status Notice if not configured */}
          {!isConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
              <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Local Development Mode</p>
                <p className="text-[11px] text-amber-800/90 mt-0.5">
                  Supabase credentials are using local defaults. Set{" "}
                  <code className="px-1 py-0.5 bg-amber-100 rounded text-amber-900 font-mono text-[10px]">
                    NEXT_PUBLIC_SUPABASE_URL
                  </code>{" "}
                  for cloud auth.
                </p>
              </div>
            </div>
          )}

          {/* Error Message */}
          {errorMessage && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-800 animate-in fade-in">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <p className="leading-snug">{errorMessage}</p>
            </div>
          )}

          {/* Confirmation Message */}
          {confirmationMessage && (
            <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-xs text-emerald-800 animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <p className="leading-snug">{confirmationMessage}</p>
            </div>
          )}

          <form onSubmit={handleSubmit} aria-busy={isSubmitting} className="space-y-3.5">
            {/* Display Name (Only in Sign Up - Mandatory) */}
            {mode === "signup" && (
              <div>
                <label htmlFor={`${fieldId}-name`} className="mb-1.5 block text-sm font-medium text-stone-800">
                  Full Name <span className="text-amber-600 font-bold">*</span>
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                  <input
                    id={`${fieldId}-name`}
                    data-initial-focus
                    name="name"
                    autoComplete="name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Jane Doe"
                    required
                    disabled={isSubmitting}
                    className="h-12 w-full pl-10 pr-3.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-all disabled:opacity-60"
                  />
                </div>
              </div>
            )}

            {/* Email Field */}
            <div>
              <label htmlFor={`${fieldId}-email`} className="mb-1.5 block text-sm font-medium text-stone-800">
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                <input
                  id={`${fieldId}-email`}
                  data-initial-focus={mode === "signin" ? true : undefined}
                  name="email"
                  autoComplete="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  disabled={isSubmitting}
                  className="h-12 w-full pl-10 pr-3.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-all disabled:opacity-60"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor={`${fieldId}-password`} className="block text-sm font-medium text-stone-800">
                  Password
                </label>
                {mode === "signup" && (
                  <span id={`${fieldId}-password-hint`} className="text-xs text-stone-600">At least 6 characters</span>
                )}
              </div>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                <input
                  id={`${fieldId}-password`}
                  name="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  aria-describedby={mode === "signup" ? `${fieldId}-password-hint` : undefined}
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  disabled={isSubmitting}
                  className="h-12 w-full pl-10 pr-10 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-all disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-stone-600 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-12 mt-2 flex items-center justify-center gap-2 rounded-xl bg-amber-600 text-sm font-semibold text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{mode === "signin" ? "Signing In..." : "Creating Account..."}</span>
                </>
              ) : (
                <span>{mode === "signin" ? "Sign In" : "Create Account"}</span>
              )}
            </button>
          </form>

          {/* Bottom Switcher */}
          <div className="pt-2 text-center text-xs text-stone-500">
            {mode === "signin" ? (
              <p>
                Don&apos;t have an account yet?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    openAuthModal("signup");
                    setErrorMessage(null);
                    setConfirmationMessage(null);
                  }}
                  disabled={isSubmitting}
                  className="rounded text-amber-700 font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-60"
                >
                  Sign Up
                </button>
              </p>
            ) : (
              <p>
                Already have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    openAuthModal("signin");
                    setErrorMessage(null);
                    setConfirmationMessage(null);
                  }}
                  disabled={isSubmitting}
                  className="rounded text-amber-700 font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:opacity-60"
                >
                  Sign In
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
