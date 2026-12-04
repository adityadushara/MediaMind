"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Library,
  CheckCircle2,
  Image as ImageIcon,
  ScanLine,
  Sparkles,
  Newspaper,
  CalendarClock,
  Settings,
  BookMarked,
  Info,
  LogOut,
  LogIn,
  UserRound,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supportsAutomations, supportsIntelligence, supportsNews } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";

export const OPEN_MOBILE_NAV_EVENT = "mediamind:open-mobile-nav";

interface SidebarProps {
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

  const primaryNav: NavItem[] = [
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    { label: "My Library", href: "/library", icon: Library },
    { label: "Completed", href: "/completed", icon: CheckCircle2 },
    { label: "Capture", href: "/capture", icon: ScanLine },
    ...(supportsIntelligence ? [{ label: "Intelligence", href: "/intelligence", icon: Sparkles }] : []),
    ...(supportsNews ? [{ label: "News", href: "/news", icon: Newspaper }] : []),
    ...(supportsAutomations ? [
      { label: "Automations", href: "/automations", icon: CalendarClock },
      { label: "Settings", href: "/settings", icon: Settings },
    ] : []),
  ];

  const evidenceNav: NavItem[] = [
    { label: "Saved Sources", href: "/sources", icon: ImageIcon },
  ];

  const isItemActive = (href: string) => {
    if (href === "/library") return pathname === "/library" || Boolean(pathname?.startsWith("/library/"));
    return pathname === href;
  };

  const renderLink = (item: NavItem, isDrawer: boolean) => {
    const Icon = item.icon;
    const isActive = isItemActive(item.href);

    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={isDrawer ? closeMobile : undefined}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "group relative flex min-h-10 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13.5px] transition-colors",
          isActive
            ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary-hover)]"
            : "font-medium text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        )}
      >
        <span className="flex items-center gap-2.5">
          <Icon
            aria-hidden="true"
            className={cn(
              "size-[17px] shrink-0 transition-colors",
              isActive ? "text-[var(--primary)]" : "text-stone-400 group-hover:text-stone-600"
            )}
          />
          <span>{item.label}</span>
        </span>
        {item.badge !== undefined && (
          <span className="rounded-md bg-[var(--primary-soft)] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--primary-hover)]">
            {item.badge}
            <span className="sr-only"> pending review</span>
          </span>
        )}
      </Link>
    );
  };

  const displayName = user?.user_metadata?.display_name || user?.email?.split("@")[0] || "User";

  const renderSidebarContent = (isDrawer: boolean) => (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-[3.75rem] items-center justify-between gap-3 px-4">
          <Link
            href={user ? "/dashboard" : "/"}
            onClick={isDrawer ? closeMobile : undefined}
            className="flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-[var(--primary)]"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-[0.6rem] bg-[var(--primary)] text-white shadow-[0_1px_2px_rgba(20,23,42,0.25)]">
              <BookMarked aria-hidden="true" className="size-4" />
            </span>
            <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-stone-900">
              MediaMind
            </span>
          </Link>
          {isDrawer && (
            <button
              type="button"
              ref={dismissRef}
              onClick={closeMobile}
              aria-label="Close navigation menu"
              className="mm-icon-button"
            >
              <X aria-hidden="true" className="size-[18px]" />
            </button>
          )}
        </div>

        <nav aria-label="Workspace" className="mt-6 flex flex-col gap-6 px-2.5">
          <div className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-stone-400">
              Workspace
            </p>
            {primaryNav.map((item) => renderLink(item, isDrawer))}
          </div>

          <div className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-stone-400">
              Evidence
            </p>
            {evidenceNav.map((item) => renderLink(item, isDrawer))}
          </div>
        </nav>
      </div>

      <div className="mt-6 px-2.5 pb-3">
        <Link
          href="/about"
          onClick={isDrawer ? closeMobile : undefined}
          className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-800"
        >
          <Info aria-hidden="true" className="size-4 text-stone-400" />
          <span>About MediaMind</span>
        </Link>

        <div className="mt-2 border-t border-stone-200 pt-3">
          {user ? (
            <div className="flex items-center gap-2">
              <Link
                href="/profile"
                onClick={isDrawer ? closeMobile : undefined}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-stone-100"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--primary-soft)] text-[11px] font-bold text-[var(--primary-hover)]"
                >
                  {displayName.slice(0, 2).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-stone-800">
                    {displayName}
                  </span>
                  <span className="block truncate text-[11px] text-stone-500">{user.email}</span>
                </span>
                <UserRound aria-hidden="true" className="size-3.5 shrink-0 text-stone-400" />
              </Link>
              <button
                type="button"
                onClick={() => void signOut().then(() => router.replace("/"))}
                title="Sign out"
                aria-label="Sign out"
                className="mm-icon-button hover:!text-rose-600"
              >
                <LogOut aria-hidden="true" className="size-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1.5">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-stone-800">Personal mode</p>
                <p className="truncate text-[11px] text-stone-500">Sign in to sync</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isDrawer) closeMobile();
                  openAuthModal("signin");
                }}
                className="mm-secondary min-h-9 px-2.5 text-xs"
              >
                <LogIn aria-hidden="true" className="size-3.5" />
                Sign in
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-[14.5rem] shrink-0 flex-col overflow-y-auto border-r border-stone-200 bg-white md:flex xl:w-[15.5rem]">
        {renderSidebarContent(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-stone-900/40 backdrop-blur-xs"
            onClick={closeMobile}
            aria-hidden="true"
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-stone-200 bg-white shadow-xl"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
