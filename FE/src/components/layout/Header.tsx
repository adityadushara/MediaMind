"use client";

import React, { useState, useRef, useEffect, useId } from "react";
import { ChevronDown, Search, Sparkles, LogIn, LogOut, Menu } from "lucide-react";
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
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2.5 border-b border-stone-200 bg-white/95 px-4 backdrop-blur-md sm:gap-4 sm:px-7 xl:px-9">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={(event) => {
            onOpenMenu?.();
            window.dispatchEvent(new CustomEvent(OPEN_MOBILE_NAV_EVENT, { detail: event.currentTarget }));
          }}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg border border-stone-200 bg-white text-stone-700 transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc] md:hidden"
        >
          <Menu aria-hidden="true" className="size-5" />
        </button>

        {(onSearchChange || onSearchSubmit) && <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit?.();
          }}
          className="relative min-w-0 max-w-md flex-1"
        >
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 size-4 text-stone-500" />
          <input
            type="search"
            value={searchQuery || ""}
            onChange={(e) => onSearchChange?.(e.target.value)}
            placeholder={searchLabel}
            aria-label={searchLabel}
            className="h-10 w-full rounded-lg border border-stone-200 bg-[#f6f7fb] pr-2.5 pl-9 text-sm text-[#181b31] transition-colors placeholder:text-stone-500 focus-visible:border-[#5344dc] focus-visible:outline-2 focus-visible:outline-[#5344dc]"
          />
        </form>}

      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {onOpenAskAI && (
          <button
            type="button"
            onClick={user ? onOpenAskAI : () => openAuthModal("signin")}
            className="flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[#ded9fa] bg-[#f5f3ff] px-2.5 text-sm font-semibold text-[#4939bd] transition-colors hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc] sm:px-3.5"
            aria-label="Ask AI"
            title="Ask AI anything about your library"
          >
            <Sparkles aria-hidden="true" className="size-4" />
            <span className="hidden sm:inline">Ask AI</span>
          </button>
        )}
        {supportsAutomations && user && <NotificationBell />}
        {user ? (
          <div
            className="relative border-l border-stone-200 pl-2 sm:pl-3"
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
              className="flex size-10 cursor-pointer items-center justify-center gap-2 rounded-lg text-[#181b31] transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc] sm:w-auto sm:px-2"
              title={user.email}
              aria-label={`Account for ${displayName}`}
              aria-expanded={isUserMenuOpen}
              aria-controls={isUserMenuOpen ? userMenuId : undefined}
            >
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#eeecff] text-xs font-bold text-[#4939bd]">
                {userInitials}
              </span>
              <span className="text-xs font-semibold max-w-[100px] truncate hidden sm:inline">
                {displayName}
              </span>
              <ChevronDown aria-hidden="true" className="hidden size-3.5 shrink-0 text-stone-500 sm:block" />
            </button>

            {isUserMenuOpen && (
              <div id={userMenuId} className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-stone-200 bg-white p-1.5 shadow-lg">
                <div className="px-4 py-2 border-b border-stone-100">
                  <p className="text-xs font-bold text-stone-900 truncate">{displayName}</p>
                  <p className="text-[11px] text-stone-500 truncate">{user.email}</p>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setIsUserMenuOpen(false);
                      await signOut();
                      router.replace("/");
                    }}
                    className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-[#5344dc]"
                  >
                    <LogOut aria-hidden="true" className="size-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal("signin")}
            className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 text-xs font-semibold text-[#181b31] transition-colors hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5344dc]"
          >
            <LogIn aria-hidden="true" className="hidden size-3.5 text-[#5344dc] sm:block" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
}
