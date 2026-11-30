"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Library,
  Image as ImageIcon,
  ScanLine,
  Sparkles,
  Newspaper,
  CalendarClock,
  Settings,
  ListChecks,
  BookMarked,
  Info,
  LogOut,
  LogIn,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supportsAutomations, supportsIntelligence, supportsNews } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

export const OPEN_MOBILE_NAV_EVENT = "mediamind:open-mobile-nav";

interface SidebarProps {
  pendingReviewCount?: number;
  showingReview?: boolean;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function Sidebar({
  pendingReviewCount = 0,
  showingReview = false,
  isMobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut, openAuthModal } = useAuth();
  const [internalMobileOpen, setInternalMobileOpen] = useState(false);
  const drawerRef = useRef<HTMLElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const mobileOpen = isMobileOpen ?? internalMobileOpen;
  const closeMobile = useCallback(() => {
    setInternalMobileOpen(false);
    onCloseMobile?.();
  }, [onCloseMobile]);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const trigger = (event as CustomEvent<unknown>).detail;
      openerRef.current = trigger instanceof HTMLElement ? trigger : null;
      setInternalMobileOpen(true);
    };
    window.addEventListener(OPEN_MOBILE_NAV_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_MOBILE_NAV_EVENT, handleOpen);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = openerRef.current ?? document.activeElement;
    dismissRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const desktop = window.matchMedia?.("(min-width: 48rem)");
    const handleDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) closeMobile();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeMobile();
      }
      if (e.key !== "Tab") return;

      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      const first = focusable?.[0];
      const last = focusable?.[focusable.length - 1];
      if (!first || !last) return;
      const focusIsInside = drawerRef.current?.contains(document.activeElement);
      if (!focusIsInside || (e.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    desktop?.addEventListener("change", handleDesktop);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      desktop?.removeEventListener("change", handleDesktop);
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      openerRef.current = null;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [mobileOpen, closeMobile]);

  const navItems: NavItem[] = [
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { label: "My Library", href: "/library", icon: Library },
    { label: "Capture", href: "/capture", icon: ScanLine },
    ...(supportsIntelligence ? [{ label: "Intelligence", href: "/intelligence", icon: Sparkles }] : []),
    ...(supportsNews ? [{ label: "News", href: "/news", icon: Newspaper }] : []),
    ...(supportsAutomations ? [
      { label: "Automations", href: "/automations", icon: CalendarClock },
      { label: "Settings", href: "/settings", icon: Settings },
    ] : []),
    {
      label: "Needs Review",
      href: "/library?verification_status=needs_review",
      icon: ListChecks,
      badge: pendingReviewCount > 0 ? pendingReviewCount : undefined,
    },
    { label: "Saved Sources", href: "/sources", icon: ImageIcon },
    { label: "About MediaMind", href: "/about", icon: Info },
  ];

  const renderSidebarContent = (isDrawer: boolean) => (
    <>
      <div>
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#5344dc] text-white">
              <BookMarked aria-hidden="true" className="size-[19px]" />
            </span>
            <span className="truncate text-lg font-semibold tracking-tight text-[#181b31]">MediaMind</span>
          </div>
          {isDrawer && (
            <button
              type="button"
              ref={dismissRef}
              onClick={closeMobile}
              aria-label="Close navigation menu"
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-stone-600 transition-colors hover:bg-stone-100 hover:text-[#181b31] focus-visible:outline-2 focus-visible:outline-[#5344dc]"
            >
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>

        <nav aria-label="Workspace" className="space-y-1 px-3 pt-7">
          <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-stone-500">
            Workspace
          </p>
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === "/library" || pathname?.startsWith("/library/")
              ? item.href === (showingReview ? "/library?verification_status=needs_review" : "/library")
              : pathname === item.href;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={isDrawer ? closeMobile : undefined}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#5344dc]",
                  item.href === "/about" && "mt-4 border-t border-stone-200 pt-3",
                  isActive
                    ? "bg-[#eeecff] font-semibold text-[#4939bd]"
                    : "text-stone-600 hover:bg-stone-100 hover:text-[#181b31]"
                )}
              >
                <span className="flex items-center gap-3">
                  <Icon aria-hidden="true" className={cn("size-[17px] shrink-0", isActive ? "text-[#5344dc]" : "text-stone-500")} />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="rounded-md bg-[#eeecff] px-1.5 py-0.5 text-xs font-semibold tabular-nums text-[#4939bd]">
                    {item.badge}
                    <span className="sr-only"> pending review</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-stone-200 p-3.5 sm:p-4">
        {user ? (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#eeecff] text-xs font-bold text-[#4939bd]">
                {(user.user_metadata?.display_name || user.email || "MM").slice(0, 2).toUpperCase()}
              </div>
              <div className="flex-1 overflow-hidden min-w-0">
                <p className="text-xs font-semibold text-stone-900 truncate">
                  {user.user_metadata?.display_name || user.email?.split("@")[0] || "User"}
                </p>
                <p className="truncate text-[11px] text-stone-500">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut().then(() => router.replace("/"))}
              title="Sign Out"
              aria-label="Sign Out"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-stone-500 transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-[#5344dc]"
            >
              <LogOut aria-hidden="true" className="size-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-stone-100 text-xs font-bold text-stone-600">
                MM
              </div>
              <div className="flex-1 overflow-hidden min-w-0">
                <p className="text-xs font-semibold text-stone-900 truncate">Personal Mode</p>
                <p className="text-[10px] text-stone-500 truncate">Sign in to sync</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isDrawer) closeMobile();
                openAuthModal("signin");
              }}
              title="Sign In"
              aria-label="Sign In"
              className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg bg-[#f5f3ff] text-[#4939bd] transition-colors hover:bg-[#eeecff] focus-visible:outline-2 focus-visible:outline-[#5344dc]"
            >
              <LogIn aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-[14.5rem] shrink-0 flex-col justify-between overflow-y-auto border-r border-stone-200 bg-white text-[#181b31] md:flex xl:w-[15.5rem]">
        {renderSidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-[#181b31]/45 backdrop-blur-xs"
            onClick={closeMobile}
            aria-hidden="true"
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col justify-between overflow-y-auto border-r border-stone-200 bg-white text-[#181b31] shadow-xl"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
