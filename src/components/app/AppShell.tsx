"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Loader2,
  LogOut,
  ScrollText,
  Settings2,
  Store,
  Trophy,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { PandaLogo } from "@/components/ui/PandaLogo";
import { useStallLive } from "@/hooks/useStallLive";
import { apiFetch, cn } from "@/lib/client-utils";
import type { SessionUser, StallDTO } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { href: "/pos", label: "Register", mobileLabel: "POS", icon: Store },
  { href: "/webhooks", label: "Webhooks", mobileLabel: "Hooks", icon: Webhook },
  { href: "/logs", label: "Raw Logs", mobileLabel: "Logs", icon: ScrollText },
  { href: "/judge", label: "Judge Summary", mobileLabel: "Judge", icon: Trophy },
  { href: "/setup", label: "Games & Setup", mobileLabel: "Setup", icon: Settings2 },
];

const NOOP_LIVE = () => {};

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  user,
  stall,
  children,
}: {
  user: SessionUser;
  stall: StallDTO;
  children: React.ReactNode;
}) {
  const pathname = usePathname() || "/pos";
  // Keeps the single shared SSE stream alive for the whole session.
  const { connected } = useStallLive(NOOP_LIVE);
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Session may already be gone — continue to login either way.
    }
    window.location.assign("/login");
  }

  const initials = (user.name || user.email || "S").trim().slice(0, 1).toUpperCase();

  return (
    <div className="min-h-dvh">
      {/* ── Desktop sidebar ─────────────────────────────────────────────── */}
      <aside className="no-print fixed inset-y-0 left-0 z-50 hidden w-[268px] flex-col overflow-hidden border-r border-line/80 bg-surface lg:flex">
        <div className="flex items-center gap-3 px-5 pb-5 pt-6">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-ink">
            <PandaLogo invert className="h-8 w-8" />
          </span>
          <div className="leading-tight">
            <p className="font-display text-[21px] font-black tracking-[-0.03em] text-ink">StallSync</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-primary ring-1 ring-ink/15" />
              Panda Games
            </p>
          </div>
        </div>

        <div className="mx-4 rounded-2xl bg-surface-2 p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-faint">Current stall</p>
          <p className="mt-1 line-clamp-2 font-display text-[15px] font-bold leading-snug tracking-tight text-ink" title={stall.name}>
            {stall.name}
          </p>
          <div className="mt-2.5 flex items-center gap-2 text-[11px] font-medium text-ink-soft">
            <span className="rounded-md bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink ring-1 ring-line">
              {stall.currency}
            </span>
            <span className="truncate font-mono text-[10px] text-ink-faint">key {stall.webhookSecretPrefix}…</span>
          </div>
        </div>

        <nav className="mt-5 flex-1 space-y-1.5 px-3" aria-label="Primary">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[14px] font-semibold transition",
                  active
                    ? "bg-primary text-ink shadow-sm shadow-ink/10"
                    : "text-ink-soft hover:bg-surface-2 hover:text-ink",
                )}
              >
                <span
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-xl transition",
                    active
                      ? "bg-ink text-primary"
                      : "bg-paper text-ink-soft group-hover:bg-surface group-hover:text-ink",
                  )}
                >
                  <Icon className="h-[17px] w-[17px]" strokeWidth={2.2} />
                </span>
                {item.label}
                {active ? <span className="ml-auto h-2 w-2 rounded-full bg-ink" /> : null}
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2.5 px-4 pb-5 pt-4">
          <div className="flex items-center justify-between rounded-2xl border border-line/80 bg-surface px-3.5 py-2.5 text-[11px] font-semibold text-ink-soft">
            <span className="flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                {connected ? (
                  <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-60 motion-safe:animate-live-ping" />
                ) : null}
                <span
                  className={cn(
                    "relative inline-flex h-2 w-2 rounded-full",
                    connected ? "bg-positive" : "bg-warning-deep",
                  )}
                />
              </span>
              {connected ? "Live updates on" : "Polling every 4s"}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wide text-ink-faint">IST</span>
          </div>

          <div className="flex items-center gap-2.5 rounded-2xl bg-surface-2 p-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-black text-ink">
              {initials}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[13px] font-semibold text-ink">{user.name || "Stall owner"}</p>
              <p className="truncate text-[11px] text-ink-faint" title={user.email}>
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Sign out"
              title="Sign out"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-ink-soft transition hover:bg-surface hover:text-ink disabled:opacity-50"
            >
              {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* ── Mobile top bar ──────────────────────────────────────────────── */}
      <header className="no-print sticky top-0 z-40 border-b border-line/70 bg-paper pt-[env(safe-area-inset-top)] lg:hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link href="/pos" className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink">
              <PandaLogo invert className="h-7 w-7" />
            </span>
            <span className="min-w-0 leading-tight">
              <span className="flex items-center gap-1.5">
                <span className="font-display text-[16px] font-black tracking-[-0.03em] text-ink">StallSync</span>
                <span className={cn("h-1.5 w-1.5 rounded-full", connected ? "bg-positive" : "bg-warning-deep")} />
              </span>
              <span className="block truncate text-[11px] font-medium text-ink-soft">{stall.name}</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label="Sign out"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:text-ink disabled:opacity-50"
          >
            {loggingOut ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* ── Content ─────────────────────────────────────────────────────── */}
      <div className="lg:pl-[268px] print:!pl-0">
        <main className="safe-px mx-auto w-full max-w-[1420px] pb-[calc(8rem+env(safe-area-inset-bottom))] pt-4 sm:pt-6 lg:pb-12 lg:pt-8 print-reset">{children}</main>
      </div>

      {/* ── Mobile bottom navigation ────────────────────────────────────── */}
      <nav
        aria-label="Primary"
        className="no-print fixed inset-x-0 bottom-0 z-50 border-t border-line/80 bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_32px_-22px_rgba(14,15,12,0.35)] lg:hidden"
      >
        <div className="safe-bottom-nav mx-auto grid max-w-lg grid-cols-5 py-1.5">
          {NAV.map((item) => {
            const active = isActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-[10px] font-bold tracking-tight transition",
                  active ? "text-ink" : "text-ink-faint hover:text-ink-soft",
                )}
              >
                <span
                  className={cn(
                    "grid h-9 w-12 place-items-center rounded-full transition",
                    active ? "bg-primary text-ink shadow-sm shadow-ink/10" : "bg-transparent",
                  )}
                >
                  <Icon className="h-[19px] w-[19px]" strokeWidth={active ? 2.4 : 2} />
                </span>
                <span className={active ? "text-ink" : undefined}>{item.mobileLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
