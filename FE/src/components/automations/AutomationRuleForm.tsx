"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { createAutomationRule } from "@/lib/api";
import { WEEKDAYS, browserTimeZone, timeZoneOptions } from "@/lib/automations";
import type { AutomationFrequency, AutomationKind, AutomationRule } from "@/types/automations";

const fieldClass = "min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm";

const KINDS: { value: AutomationKind; label: string; hint: string }[] = [
  { value: "news_briefing", label: "Scheduled briefing", hint: "Collects matching articles into a private briefing." },
  { value: "topic_alert", label: "Topic alert", hint: "Notifies you when matching articles are collected." },
];

export function AutomationRuleForm({
  onCreated,
  onCancel,
}: {
  onCreated: (rule: AutomationRule) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<AutomationKind>("news_briefing");
  const [freq, setFreq] = useState<AutomationFrequency>("daily");
  const [time, setTime] = useState("09:00");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [timezone, setTimezone] = useState(browserTimeZone);
  const [q, setQ] = useState("");
  const [topic, setTopic] = useState("");
  const [region, setRegion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const weekly = freq === "weekly";

  function toggleWeekday(value: number) {
    setWeekdays((current) => current.includes(value)
      ? current.filter((day) => day !== value)
      : [...current, value].sort((a, b) => a - b));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!time) {
      setError("Choose a time for this automation.");
      return;
    }
    if (weekly && weekdays.length === 0) {
      setError("Choose at least one weekday for a weekly automation.");
      return;
    }
    setPending(true);
    try {
      onCreated(await createAutomationRule({
        kind,
        schedule: { freq, time, weekdays: weekly ? weekdays : null },
        timezone,
        params: { q: q.trim() || null, topic: topic.trim() || null, region: region.trim() || null },
        enabled: true,
      }));
    } catch {
      setError("Couldn’t create this automation. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form aria-label="New automation" onSubmit={submit} className="mt-4 space-y-4 border-t border-stone-200 pt-4">
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      <fieldset disabled={pending} className="space-y-4">
        <fieldset>
          <legend className="text-sm font-medium">Automation type</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {KINDS.map((option) => (
              <label key={option.value} className="flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border border-stone-200 p-3 text-sm has-checked:border-[#cdd1ff] has-checked:bg-[var(--primary-soft)]">
                <input
                  type="radio"
                  name="automation-kind"
                  className="mt-1 size-4 accent-[var(--primary)]"
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => setKind(option.value)}
                />
                <span>
                  <span className="block font-semibold">{option.label}</span>
                  <span className="block text-xs text-stone-600">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            Frequency
            <select className={fieldClass} value={freq} onChange={(event) => setFreq(event.target.value as AutomationFrequency)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Time
            <input type="time" className={fieldClass} value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>

        {weekly && (
          <fieldset>
            <legend className="text-sm font-medium">Weekdays</legend>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day) => (
                <label
                  key={day.value}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-stone-200 px-2.5 text-sm has-checked:border-[#cdd1ff] has-checked:bg-[var(--primary-soft)]"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    checked={weekdays.includes(day.value)}
                    onChange={() => toggleWeekday(day.value)}
                  />
                  <span aria-hidden="true">{day.short}</span>
                  <span className="sr-only">{day.long}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <label className="grid gap-1 text-sm font-medium">
          Timezone
          <select className={fieldClass} value={timezone} onChange={(event) => setTimezone(event.target.value)}>
            {timeZoneOptions().map((zone) => <option key={zone} value={zone}>{zone}</option>)}
          </select>
        </label>

        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="text-sm font-medium">Filters</legend>
          <p className="text-xs text-stone-600 sm:col-span-2">Leave a filter blank to include every article.</p>
          <label className="grid gap-1 text-sm font-medium sm:col-span-2">
            Search text
            <input type="search" maxLength={160} className={fieldClass} value={q} onChange={(event) => setQ(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Topic
            <input type="text" maxLength={80} className={fieldClass} value={topic} onChange={(event) => setTopic(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Region
            <input type="text" maxLength={80} className={fieldClass} value={region} onChange={(event) => setRegion(event.target.value)} />
          </label>
        </fieldset>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="mm-primary" disabled={pending}>
          {pending && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
          {pending ? "Creating…" : "Create automation"}
        </button>
        <button type="button" className="mm-secondary" disabled={pending} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
