"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { getNotifications, markAllNotificationsRead, markNotificationRead } from "@/lib/api";
import { formatDateTime, formatRelativeTime, hasValidDate, isNotificationUnread } from "@/lib/automations";
import type { NotificationItem, NotificationPage } from "@/types/automations";

const POLL_INTERVAL_MS = 60_000;

export function NotificationBell() {
  const [isOpen, setIsOpen] = useState(false);
  const [data, setData] = useState<NotificationPage | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"read" | "all" | null>(null);
  const [retry, setRetry] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const page = await getNotifications(1, signal);
      if (signal.aborted) return;
      setData(page);
      setError("");
    } catch {
      if (!signal.aborted) setError("Couldn’t load notifications.");
    } finally {
      if (!signal.aborted) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void load(controller.signal));
    const timer = window.setInterval(() => void load(controller.signal), POLL_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load, retry]);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const unread = data?.unread_count ?? 0;

  async function readItem(item: NotificationItem) {
    if (!isNotificationUnread(item) || pending !== null) return;
    setPending("read");
    setError("");
    try {
      await markNotificationRead(item.id);
      setData((current) => current ? {
        ...current,
        items: current.items.map((entry) => entry.id === item.id
          ? { ...entry, read: true, read_at: entry.read_at ?? new Date().toISOString() }
          : entry),
        unread_count: Math.max(0, current.unread_count - 1),
      } : current);
    } catch {
      setError("Couldn’t mark this notification read. Try again.");
    } finally {
      setPending(null);
    }
  }

  async function readAll() {
    if (unread === 0 || pending !== null) return;
    setPending("all");
    setError("");
    try {
      await markAllNotificationsRead();
      setData((current) => current ? {
        ...current,
        items: current.items.map((entry) => ({ ...entry, read: true, read_at: entry.read_at ?? new Date().toISOString() })),
        unread_count: 0,
      } : current);
    } catch {
      setError("Couldn’t mark all notifications read. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div
      ref={containerRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && isOpen) {
          event.stopPropagation();
          setIsOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={buttonRef}
        onClick={() => setIsOpen((open) => !open)}
        aria-label={unread > 0 ? `Notifications (${unread} unread)` : "Notifications"}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        className="relative grid size-10 cursor-pointer place-items-center rounded-lg text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
      >
        <Bell aria-hidden="true" className="size-5" />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-bold tabular-nums text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          id={panelId}
          role="region"
          aria-label="Notifications"
          className="absolute right-0 z-30 mt-2 w-[min(21rem,calc(100vw-2rem))] rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-3 py-2">
            <p className="text-xs font-bold text-stone-900">Notifications</p>
            <button
              type="button"
              onClick={() => void readAll()}
              disabled={unread === 0 || pending !== null}
              className="min-h-9 rounded-lg px-2 text-[11px] font-semibold text-[var(--primary-hover)] transition-colors hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Mark all read
            </button>
          </div>

          {error && (
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
              <p role="alert" className="text-xs text-rose-800">{error}</p>
              <button type="button" className="text-[11px] font-semibold text-[var(--primary-hover)] underline" onClick={() => {
                setError("");
                setRetry((value) => value + 1);
              }}>Retry</button>
            </div>
          )}

          {!loaded && !data ? (
            <p role="status" className="px-3 py-3 text-xs text-stone-600">Loading notifications…</p>
          ) : !data || data.items.length === 0 ? (
            <p className="px-3 py-3 text-xs text-stone-600">No notifications yet.</p>
          ) : (
            <ul aria-label="Latest notifications" className="max-h-96 overflow-y-auto">
              {data.items.map((item) => {
                const itemUnread = isNotificationUnread(item);
                const absolute = formatDateTime(item.created_at);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void readItem(item)}
                      disabled={pending !== null}
                      className={`block w-full cursor-pointer rounded-lg p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[var(--primary)] disabled:cursor-not-allowed ${
                        itemUnread ? "bg-[var(--primary-soft)] hover:bg-[var(--primary-soft)]" : "hover:bg-stone-50"
                      }`}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="wrap-anywhere text-sm font-semibold text-stone-900">
                          {itemUnread && <span className="sr-only">Unread. </span>}
                          {item.title}
                        </span>
                        {itemUnread && <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-[var(--primary)]" />}
                      </span>
                      <span className="mt-0.5 block wrap-anywhere text-xs text-stone-700">{item.body}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-stone-500">
                        <span className="rounded bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-700">{item.kind}</span>
                        <time dateTime={hasValidDate(item.created_at) ? new Date(item.created_at).toISOString() : undefined} title={absolute ?? undefined}>
                          {formatRelativeTime(item.created_at)}
                        </time>
                        {absolute && <span className="sr-only">({absolute})</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
