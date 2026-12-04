"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Loader2, LogOut, Mail, ShieldCheck, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase/client";
import { getAccountProfile, updateAccountProfile } from "@/lib/api";
import type { AccountProfile } from "@/types";

type Notice = { text: string; error: boolean } | null;

const MIN_PASSWORD = 8;

function ProfileScreen() {
  const router = useRouter();
  const { user, signOut } = useAuth();

  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [displayName, setDisplayName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [nameNotice, setNameNotice] = useState<Notice>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<Notice>(null);

  const metadataName = (user?.user_metadata?.display_name as string | undefined) ?? "";

  useEffect(() => {
    let alive = true;
    void getAccountProfile()
      .then((data) => {
        if (!alive) return;
        setProfile(data);
        setDisplayName(data.display_name || metadataName);
      })
      .catch(() => {
        if (!alive) return;
        setNameNotice({ text: "Could not load your saved profile. You can still save a new name.", error: true });
      })
      .finally(() => {
        if (alive) setLoadingProfile(false);
      });
    return () => {
      alive = false;
    };
    // metadataName only seeds the field when the profile row has no name yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveName = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      const trimmed = displayName.trim().replace(/\s+/g, " ");
      if (!trimmed) {
        setNameNotice({ text: "Enter a name to save.", error: true });
        return;
      }
      setSavingName(true);
      setNameNotice(null);
      try {
        const updated = await updateAccountProfile(trimmed);
        setProfile(updated);
        setDisplayName(updated.display_name ?? trimmed);
        // Keep the auth metadata in step so the header and sidebar agree.
        await supabase.auth.updateUser({ data: { display_name: updated.display_name ?? trimmed } });
        setNameNotice({ text: "Name saved.", error: false });
      } catch (error) {
        setNameNotice({
          text: error instanceof Error ? error.message : "Could not save your name.",
          error: true,
        });
      } finally {
        setSavingName(false);
      }
    },
    [displayName]
  );

  const email = user?.email ?? null;

  const savePassword = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      setPasswordNotice(null);
      if (!email) {
        setPasswordNotice({ text: "Your account has no email address on file.", error: true });
        return;
      }
      if (newPassword.length < MIN_PASSWORD) {
        setPasswordNotice({ text: `Use at least ${MIN_PASSWORD} characters.`, error: true });
        return;
      }
      if (newPassword !== confirmPassword) {
        setPasswordNotice({ text: "The two new passwords do not match.", error: true });
        return;
      }
      if (newPassword === currentPassword) {
        setPasswordNotice({ text: "Choose a password different from the current one.", error: true });
        return;
      }

      setSavingPassword(true);
      try {
        // Re-authenticate first: an unattended browser must not be able to
        // change the password of a signed-in session.
        const { error: verifyError } = await supabase.auth.signInWithPassword({
          email,
          password: currentPassword,
        });
        if (verifyError) {
          setPasswordNotice({ text: "That current password is not correct.", error: true });
          return;
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) {
          setPasswordNotice({ text: error.message, error: true });
          return;
        }
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setPasswordNotice({ text: "Password updated.", error: false });
      } catch {
        setPasswordNotice({ text: "Could not change the password. Try again.", error: true });
      } finally {
        setSavingPassword(false);
      }
    },
    [email, currentPassword, newPassword, confirmPassword]
  );

  const memberSince = (() => {
    const raw = profile?.created_at ?? user?.created_at;
    if (!raw) return "Not recorded";
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? "Not recorded" : date.toLocaleDateString(undefined, { dateStyle: "long" });
  })();

  const notice = (value: Notice) =>
    value ? (
      <p
        role={value.error ? "alert" : "status"}
        className={`flex items-center gap-1.5 text-[12px] font-medium ${value.error ? "text-rose-600" : "text-emerald-600"}`}
      >
        {value.error ? <AlertCircle className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}
        {value.text}
      </p>
    ) : null;

  return (
    <div className="flex min-h-screen bg-[var(--background)] text-stone-900">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <main className="mx-auto w-full max-w-3xl flex-1 space-y-4 px-4 py-5 sm:px-6 sm:py-7">
          <section className="mm-page-intro">
            <div className="flex min-w-0 items-center gap-3.5">
              <span
                aria-hidden="true"
                className="grid size-12 shrink-0 place-items-center rounded-full bg-white text-base font-semibold text-[var(--primary-hover)] ring-1 ring-stone-200"
              >
                {(displayName || user?.email || "MM").slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="mm-eyebrow">Account</p>
                <h1 className="mt-0.5 truncate text-[1.4rem] font-semibold tracking-[-0.025em] sm:text-[1.6rem]">
                  {displayName || "Your profile"}
                </h1>
                <p className="mt-0.5 truncate text-[13px] text-stone-500">{user?.email}</p>
              </div>
            </div>
          </section>

          <form onSubmit={saveName} className="mm-surface space-y-4 p-5">
            <div className="flex items-center gap-2">
              <UserRound className="size-4 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="mm-section-title">Profile</h2>
            </div>
            <div>
              <label htmlFor="display-name" className="mm-label">
                Display name
              </label>
              <input
                id="display-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                maxLength={60}
                autoComplete="name"
                placeholder={loadingProfile ? "Loading…" : "Your name"}
                disabled={loadingProfile || savingName}
                className="mm-field"
              />
              <p className="mt-1.5 text-[11.5px] text-stone-500">
                Shown in the sidebar, the header menu and anywhere your library refers to you.
              </p>
            </div>
            <div className="flex items-center justify-between gap-3">
              {notice(nameNotice)}
              <button type="submit" disabled={loadingProfile || savingName} className="mm-primary ml-auto">
                {savingName && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                Save name
              </button>
            </div>
          </form>

          <form onSubmit={savePassword} className="mm-surface space-y-4 p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="size-4 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="mm-section-title">Password</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="current-password" className="mm-label">
                  Current password
                </label>
                <input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  className="mm-field"
                />
              </div>
              <div>
                <label htmlFor="new-password" className="mm-label">
                  New password
                </label>
                <input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD}
                  className="mm-field"
                />
              </div>
              <div>
                <label htmlFor="confirm-password" className="mm-label">
                  Confirm new password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={MIN_PASSWORD}
                  className="mm-field"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              {notice(passwordNotice)}
              <button type="submit" disabled={savingPassword} className="mm-primary ml-auto">
                {savingPassword && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                Update password
              </button>
            </div>
          </form>

          <section className="mm-surface p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-[var(--primary)]" aria-hidden="true" />
              <h2 className="mm-section-title">Account</h2>
            </div>
            <dl className="mt-4 divide-y divide-stone-100">
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <dt className="flex items-center gap-2 text-[12.5px] text-stone-500">
                  <Mail className="size-3.5" aria-hidden="true" /> Email
                </dt>
                <dd className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium text-stone-800">
                  <span className="truncate">{user?.email ?? "Not set"}</span>
                  <span className="rounded-full border border-stone-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-400">
                    Managed by sign-in
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 py-2.5">
                <dt className="text-[12.5px] text-stone-500">Member since</dt>
                <dd className="text-[12.5px] font-medium text-stone-800">{memberSince}</dd>
              </div>
            </dl>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-stone-100 pt-4">
              <p className="text-[11.5px] text-stone-500">Sign out of this browser. Your library stays saved.</p>
              <button
                type="button"
                onClick={() => void signOut().then(() => router.replace("/"))}
                className="mm-secondary"
              >
                <LogOut className="size-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AuthGuard featureName="your profile">
      <ProfileScreen />
    </AuthGuard>
  );
}
