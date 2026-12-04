"use client";

import React, { useState, useRef, useEffect, useId } from "react";
import { ChevronDown, Search, Sparkles, LogIn, LogOut, Menu, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { supportsAutomations } from "@/lib/api";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { OPEN_MOBILE_NAV_EVENT } from "./Sidebar";

interface HeaderProps {
  onOpenUpload?: () => void;
  onOpenAskAI?: () => void;
  onOpenMenu?: () => void;
  searchQuery?: string;
  searchLabel?: string;
  onSearchChange?: (q: string) => void;
  /** Called when the user presses Enter in the search field. */
  onSearchSubmit?: () => void;
}

export function Header({
  onOpenAskAI,
  onOpenMenu,
  searchQuery,
  searchLabel = "Search your library",
  onSearchChange,
  onSearchSubmit,
}: HeaderProps) {
  const { user, signOut, openAuthModal } = useAuth();
  const router = useRouter();
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);
  const userMenuId = useId();

  useEffect(() => {
    if (!isUserMenuOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isUserMenuOpen]);

  const displayName =
    user?.user_metadata?.display_name || user?.email?.split("@")[0] || "User";
  const userInitials = displayName.slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-20 flex h-[3.75rem] items-center justify-between gap-3 border-b border-stone-200 bg-white/85 px-4 backdrop-blur-md sm:px-6 xl:px-8">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={(event) => {
            onOpenMenu?.();
            window.dispatchEvent(new CustomEvent(OPEN_MOBILE_NAV_EVENT, { detail: event.currentTarget }));
          }}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          className="grid size-9 shrink-0 place-items-center rounded-lg border border-stone-200 bg-white text-stone-600 transition-colors hover:bg-stone-50 md:hidden"
        >
          <Menu aria-hidden="true" className="size-[18px]" />
        </button>

        {(onSearchChange || onSearchSubmit) && (
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              onSearchSubmit?.();
            }}
            className="relative min-w-0 max-w-sm flex-1"
          >
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={searchQuery || ""}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder={searchLabel}
              aria-label={searchLabel}
              className="h-9 w-full rounded-lg border border-stone-200 bg-stone-50 pr-3 pl-9 text-[13px] text-stone-900 transition-colors placeholder:text-stone-400 hover:border-stone-300 focus:border-[var(--primary)] focus:bg-white focus:shadow-[0_0_0_3px_rgba(83,68,220,0.12)]"
            />
          </form>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {onOpenAskAI && (
          <button
            type="button"
            onClick={user ? onOpenAskAI : () => openAuthModal("signin")}
            className="mm-secondary h-9 min-h-9 gap-1.5 px-2.5 text-[13px]"
            aria-label="Ask AI"
            title="Ask AI anything about your library"
          >
            <Sparkles aria-hidden="true" className="size-3.5 text-[var(--primary)]" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>
        )}
        {supportsAutomations && user && <NotificationBell />}
        {user ? (
          <div
            className="relative"
            ref={userMenuRef}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setIsUserMenuOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && isUserMenuOpen) {
                event.stopPropagation();
                setIsUserMenuOpen(false);
                userMenuButtonRef.current?.focus();
              }
            }}
          >
            <button
              type="button"
              ref={userMenuButtonRef}
              onClick={() => setIsUserMenuOpen((open) => !open)}
              className="flex h-9 items-center gap-2 rounded-full pl-0.5 pr-1 transition-colors hover:bg-stone-100 sm:pr-2"
              title={user.email}
              aria-label={`Account for ${displayName}`}
              aria-expanded={isUserMenuOpen}
              aria-controls={isUserMenuOpen ? userMenuId : undefined}
            >
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--primary-soft)] text-[11px] font-bold text-[var(--primary-hover)]"
              >
                {userInitials}
              </span>
              <span className="hidden max-w-[110px] truncate text-[12.5px] font-semibold text-stone-700 sm:inline">
                {displayName}
              </span>
              <ChevronDown aria-hidden="true" className="hidden size-3.5 shrink-0 text-stone-400 sm:block" />
            </button>

            {isUserMenuOpen && (
              <div
                id={userMenuId}
                className="absolute right-0 z-30 mt-2 w-60 overflow-hidden rounded-xl border border-stone-200 bg-white shadow-[var(--shadow-lg)]"
              >
                <div className="border-b border-stone-100 px-3.5 py-3">
                  <p className="truncate text-[13px] font-semibold text-stone-900">{displayName}</p>
                  <p className="truncate text-[11.5px] text-stone-500">{user.email}</p>
                </div>
                <div className="p-1.5">
                  <Link
                    href="/profile"
                    onClick={() => setIsUserMenuOpen(false)}
                    className="flex min-h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium text-stone-700 transition-colors hover:bg-stone-100"
                  >
                    <UserRound aria-hidden="true" className="size-4 text-stone-400" />
                    Profile settings
                  </Link>
                  <button
                    type="button"
                    onClick={async () => {
                      setIsUserMenuOpen(false);
                      await signOut();
                      router.replace("/");
                    }}
                    className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-medium text-rose-600 transition-colors hover:bg-rose-50"
                  >
                    <LogOut aria-hidden="true" className="size-4" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal("signin")}
            className="mm-primary h-9 min-h-9 gap-1.5 px-3 text-[13px]"
          >
            <LogIn aria-hidden="true" className="size-3.5" />
            <span>Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
