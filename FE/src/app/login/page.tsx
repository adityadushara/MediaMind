"use client";

import React, { useState, useEffect, useId, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import {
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
  ArrowLeft,
} from "lucide-react";

function LoginForm() {
  const fieldId = useId();
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("mode") === "signup" ? "signup" : "signin";
  const requestedPath = searchParams.get("redirect");
  const redirectPath = requestedPath?.startsWith("/") &&
    !requestedPath.startsWith("//") &&
    !/[\\\s]/.test(requestedPath) ? requestedPath : "/dashboard";

  const { user, signIn, signUp, isConfigured } = useAuth();

  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  // If already authenticated, redirect
  useEffect(() => {
    if (user) {
      router.replace(redirectPath);
    }
  }, [user, router, redirectPath]);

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
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col bg-stone-50 px-4 py-5 sm:px-8 sm:py-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
        <div className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold tracking-tight text-stone-900">
          <span className="grid size-8 place-items-center rounded-lg bg-amber-600 text-white"><BookMarked className="size-4" aria-hidden="true" /></span>
          MediaMind
        </div>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-lg text-xs font-semibold text-stone-600 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 sm:text-sm"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to MediaMind
        </Link>
      </div>

      <div className="mx-auto my-auto grid w-full max-w-5xl gap-8 py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center lg:gap-16">
        <aside className="hidden min-h-[28rem] flex-col justify-between rounded-[2rem] border border-amber-200 bg-amber-100 p-9 text-stone-900 md:flex lg:p-12">
          <div className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-800">The personal media library</div>
          <div>
            <p className="max-w-sm text-5xl font-semibold leading-[1.02] tracking-[-0.055em] lg:text-6xl">A home for everything you want to revisit.</p>
            <p className="mt-5 max-w-xs text-base leading-relaxed text-stone-700">Turn screenshots into a searchable collection of the books, films, videos and courses you want to keep.</p>
          </div>
          <div className="border-t border-amber-200 pt-4 text-sm font-semibold text-amber-800">Capture. Review. Rediscover.</div>
        </aside>

        <div className="mx-auto w-full max-w-md overflow-hidden rounded-[1.5rem] border border-stone-200 bg-white shadow-sm">
          <div className="px-5 pt-6 sm:px-8 sm:pt-8">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-amber-700">Your personal library</p>
            <h1 className="text-3xl font-semibold leading-tight tracking-tight text-stone-900">
              {mode === "signin" ? "Sign in to MediaMind" : "Create your account"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-stone-600">
              {mode === "signin"
                ? "Pick up where you left off in your library."
                : "Start collecting and reviewing what you discover."}
            </p>

            {/* Mode Switch Tabs */}
            <div className="mt-5 flex rounded-xl border border-stone-200 bg-stone-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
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

          {/* Form Body */}
          <div className="space-y-4 px-5 pb-6 pt-5 sm:px-8 sm:pb-8">
            {!isConfigured && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                <Sparkles className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Local Development Mode</p>
                  <p className="text-[11px] text-amber-800/90 mt-0.5">
                    Set <code className="px-1 py-0.5 bg-amber-100 rounded text-amber-900 font-mono text-[10px]">NEXT_PUBLIC_SUPABASE_URL</code> and ANON key for cloud auth.
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs text-rose-800 animate-in fade-in">
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <p className="leading-snug">{errorMessage}</p>
              </div>
            )}

            {confirmationMessage && (
              <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2 text-xs text-emerald-800 animate-in fade-in">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="leading-snug">{confirmationMessage}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} aria-busy={isSubmitting} className="space-y-4">
              {mode === "signup" && (
                <div>
                  <label htmlFor={`${fieldId}-name`} className="mb-1.5 block text-sm font-medium text-stone-800">
                    Full Name <span className="text-amber-600 font-bold">*</span>
                  </label>
                  <div className="relative">
                    <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                    <input
                      id={`${fieldId}-name`}
                      name="name"
                      autoComplete="name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Jane Doe"
                      required
                      disabled={isSubmitting}
                      className="h-12 w-full pl-10 pr-3.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-[border-color,box-shadow] disabled:opacity-60"
                    />
                  </div>
                </div>
              )}

              <div>
                <label htmlFor={`${fieldId}-email`} className="mb-1.5 block text-sm font-medium text-stone-800">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                  <input
                    id={`${fieldId}-email`}
                    name="email"
                    autoComplete="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    required
                    disabled={isSubmitting}
                    className="h-12 w-full pl-10 pr-3.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-[border-color,box-shadow] disabled:opacity-60"
                  />
                </div>
              </div>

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
                    className="h-12 w-full pl-10 pr-10 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-400 focus:outline-none focus:border-amber-600 focus:shadow-[0_0_0_3px_rgba(217,119,6,0.15)] transition-[border-color,box-shadow] disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-stone-600 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-amber-600"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 mt-3 flex items-center justify-center gap-2 rounded-xl bg-amber-600 text-sm font-semibold text-white transition-colors hover:bg-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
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

            <div className="pt-2 text-center text-xs text-stone-500">
              {mode === "signin" ? (
                <p>
                  Don&apos;t have an account yet?{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode("signup");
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
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div role="status" aria-label="Loading sign-in page" className="flex min-h-dvh items-center justify-center bg-stone-50">
          <Loader2 className="h-6 w-6 animate-spin text-amber-600" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
