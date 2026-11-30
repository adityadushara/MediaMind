import type { AutomationKind, AutomationParams, AutomationSchedule } from "@/types/automations";

/**
 * Weekday numbering shared with the API: Monday = 0 … Sunday = 6
 * (Python's `date.weekday()`), not JavaScript's Sunday-first `Date#getDay()`.
 * Change this table's order if the backend settles on another convention.
 */
export const WEEKDAYS = [
  { value: 0, short: "Mon", long: "Monday" },
  { value: 1, short: "Tue", long: "Tuesday" },
  { value: 2, short: "Wed", long: "Wednesday" },
  { value: 3, short: "Thu", long: "Thursday" },
  { value: 4, short: "Fri", long: "Friday" },
  { value: 5, short: "Sat", long: "Saturday" },
  { value: 6, short: "Sun", long: "Sunday" },
] as const;

export const KIND_LABELS: Record<AutomationKind, string> = {
  news_briefing: "Scheduled briefing",
  topic_alert: "Topic alert",
};

function weekdayName(value: number, field: "short" | "long"): string {
  return WEEKDAYS.find((day) => day.value === value)?.[field] ?? `Day ${value}`;
}

/** e.g. "Daily at 09:00 (Asia/Calcutta)" or "Weekly on Mon, Thu at 18:30 (Asia/Calcutta)". */
export function formatSchedule(schedule: AutomationSchedule, timezone: string): string {
  const days = (schedule.weekdays ?? []).map((value) => weekdayName(value, "short"));
  const when = schedule.freq === "weekly"
    ? days.length
      ? `Weekly on ${days.join(", ")} at ${schedule.time}`
      : `Weekly at ${schedule.time}`
    : `Daily at ${schedule.time}`;
  return timezone ? `${when} (${timezone})` : when;
}

/** Mirrors the News briefing history label so rules and briefings read the same. */
export function formatFilterSummary({ q, topic, region }: AutomationParams): string {
  return [q ? `Search: “${q}”` : "", topic, region].filter(Boolean).join(" · ") || "All articles";
}

export function isNotificationUnread(item: { read?: boolean; read_at?: string | null }): boolean {
  if (typeof item.read === "boolean") return !item.read;
  return !item.read_at;
}

export function hasValidDate(value: string | null | undefined): boolean {
  return Boolean(value) && Number.isFinite(new Date(value as string).getTime());
}

/** Absolute, locale-aware timestamp; `null` when the value is missing or unparseable. */
export function formatDateTime(value: string | null | undefined): string | null {
  if (!hasValidDate(value)) return null;
  return new Date(value as string).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatRelativeTime(value: string | null | undefined, now = Date.now()): string {
  if (!hasValidDate(value)) return "Unknown time";
  const deltaMs = now - new Date(value as string).getTime();
  const future = deltaMs < 0;
  const minutes = Math.floor(Math.abs(deltaMs) / 60_000);
  if (minutes < 1) return "Just now";
  const amount = minutes < 60
    ? `${minutes} min`
    : minutes < 60 * 24
      ? `${Math.floor(minutes / 60)} hr`
      : minutes < 60 * 24 * 7
        ? `${Math.floor(minutes / (60 * 24))} ${Math.floor(minutes / (60 * 24)) === 1 ? "day" : "days"}`
        : formatDateTime(value as string) ?? "Unknown time";
  return future ? `in ${amount}` : `${amount} ago`;
}

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function timeZoneOptions(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set([browserTimeZone(), ...supported])].sort();
}
