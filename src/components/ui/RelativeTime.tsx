"use client";

import { memo, useSyncExternalStore } from "react";
import { formatIstDateTime, formatIstTime, relativeTime } from "@/lib/client-utils";

const TICK_MS = 30_000;

/**
 * One shared 30-second clock for every relative timestamp on the page so a
 * long ledger does not create hundreds of intervals/state updates.
 */
let currentNow: number | null = null;
let timer: number | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    currentNow = Date.now();
    timer = window.setInterval(() => {
      currentNow = Date.now();
      notify();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
      currentNow = null;
    }
  };
}

function getSnapshot(): number | null {
  return currentNow;
}

function getServerSnapshot(): number | null {
  return null;
}

/**
 * Renders the absolute IST time on the server/first paint, then switches to a
 * live "4m ago" label after mount so SSR and hydration always match.
 */
export const RelativeTime = memo(function RelativeTime({ iso, className }: { iso: string; className?: string }) {
  const now = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  return (
    <time dateTime={iso} title={formatIstDateTime(iso)} className={className} suppressHydrationWarning>
      {now === null ? formatIstTime(iso) : relativeTime(iso, now)}
    </time>
  );
});
