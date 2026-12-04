"use client";

import { useEffect, useState } from "react";
import { Settings } from "lucide-react";
import { Header } from "@/components/layout/Header";
import { Sidebar } from "@/components/layout/Sidebar";
import { useAuth } from "@/context/AuthContext";
import { getSettings, supportsAutomations } from "@/lib/api";
import type { SettingsResponse } from "@/types/automations";
import { NotificationSettings } from "./NotificationSettings";
import { DataControls } from "./DataControls";

export function SettingsWorkspace() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!supportsAutomations) return;
    const controller = new AbortController();
    void getSettings(controller.signal)
      .then((response) => { if (!controller.signal.aborted) setSettings(response); })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setSettled(true); });
    return () => controller.abort();
  }, [retry]);

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-[#14172a]">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Header />
        <main className="mm-workspace max-w-3xl">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Settings aria-hidden="true" className="size-6 text-[var(--primary)]" /> Settings
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-stone-600">
              Manage notifications, review your account, and clear stored data.
            </p>
          </div>

          {!supportsAutomations ? (
            <p className="mm-surface p-5 text-sm text-stone-600">Automations requires the FastAPI runtime.</p>
          ) : (
            <>
              <section aria-labelledby="settings-account-title" className="mm-surface p-4 sm:p-5">
                <h2 id="settings-account-title" className="text-lg font-semibold">Account</h2>
                <p className="mt-1 text-sm text-stone-600">You are signed in as</p>
                <p className="mt-2 inline-flex min-h-11 items-center rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold wrap-anywhere">
                  {user?.email ?? "Email unavailable"}
                </p>
              </section>

              {!settled ? <p role="status" className="text-sm text-stone-600">Loading settings…</p> : error || !settings ? (
                <div className="mm-surface flex flex-wrap items-center gap-3 p-4">
                  <p role="alert" className="text-sm text-rose-800">Couldn’t load your settings.</p>
                  <button type="button" className="mm-secondary" onClick={() => {
                    setSettled(false);
                    setError(false);
                    setRetry((value) => value + 1);
                  }}>Retry settings</button>
                </div>
              ) : (
                <NotificationSettings preferences={settings.preferences} />
              )}

              <DataControls />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
