"use client";

import { useState } from "react";
import { updateSettings } from "@/lib/api";
import type { NotificationPreferences, SettingsPreferences } from "@/types/automations";
import { Switch } from "@/components/ui/Switch";

const TOGGLES: { key: keyof NotificationPreferences; label: string; hint: string }[] = [
  { key: "briefings", label: "Scheduled briefings", hint: "Notify me when a scheduled briefing finishes." },
  { key: "topic_alerts", label: "Topic alerts", hint: "Notify me when new articles match an alert." },
];

export function NotificationSettings({ preferences }: { preferences: SettingsPreferences }) {
  const [notifications, setNotifications] = useState(preferences.notifications);
  const [saving, setSaving] = useState<keyof NotificationPreferences | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  async function save(key: keyof NotificationPreferences, value: boolean) {
    const previous = notifications;
    const next = { ...notifications, [key]: value };
    setNotifications(next);
    setSaving(key);
    setSaved(false);
    setError("");
    try {
      const response = await updateSettings({ ...preferences, notifications: next });
      setNotifications(response.preferences?.notifications ?? next);
      setSaved(true);
    } catch {
      setNotifications(previous);
      setError("Couldn’t save your notification preferences. Try again.");
    } finally {
      setSaving(null);
    }
  }

  return (
    <section aria-labelledby="settings-notifications-title" className="mm-surface p-4 sm:p-5">
      <h2 id="settings-notifications-title" className="text-lg font-semibold">Notifications</h2>
      <p className="mt-1 text-sm text-stone-600">Choose which completed automations notify you. Changes save immediately.</p>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2.5 text-sm text-rose-800">{error}</p>}
      <ul className="mt-3 divide-y divide-stone-100">
        {TOGGLES.map(({ key, label, hint }) => (
          <li key={key} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">{label}</p>
              <p className="text-xs text-stone-600">{hint}</p>
            </div>
            <Switch
              checked={notifications[key]}
              label={label}
              pendingLabel={saving === key ? "Saving…" : undefined}
              disabled={saving !== null}
              onChange={(value) => void save(key, value)}
            />
          </li>
        ))}
      </ul>
      <p role="status" className="mt-2 min-h-5 text-xs text-emerald-800">{saved ? "Preferences saved." : ""}</p>
    </section>
  );
}
