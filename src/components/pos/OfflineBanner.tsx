"use client";

import { memo } from "react";
import { CloudOff, RefreshCw, RotateCcw, Trash2, WifiOff } from "lucide-react";
import type { QueuedEntry } from "@/hooks/useOfflineQueue";
import { cn } from "@/lib/client-utils";

interface OfflineBannerProps {
  online: boolean;
  queue: QueuedEntry[];
  syncing: boolean;
  onSync: () => void;
  onRetryFailed: () => void;
  onDiscard: (id: string) => void;
}

/** Shows connectivity + the on-device offline queue with manual sync controls. */
export const OfflineBanner = memo(function OfflineBanner({ online, queue, syncing, onSync, onRetryFailed, onDiscard }: OfflineBannerProps) {
  if (online && queue.length === 0) return null;

  const pending = queue.filter((entry) => !entry.failed);
  const failed = queue.filter((entry) => entry.failed);

  return (
    <section
      aria-live="polite"
      className={cn(
        "no-print mb-4 rounded-3xl border p-3.5 shadow-sm motion-safe:animate-fade-up sm:p-4",
        !online ? "border-warning/70 bg-warning-soft" : "border-primary/50 bg-primary-pale/75",
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={cn(
            "grid h-10 w-10 shrink-0 place-items-center rounded-full",
            !online ? "bg-warning text-ink" : "bg-primary text-ink",
          )}
        >
          {syncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : !online ? <WifiOff className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-ink">
            {!online
              ? "You're offline — keep selling, nothing gets lost"
              : syncing
                ? `Syncing ${pending.length} ${pending.length === 1 ? "entry" : "entries"}…`
                : `${pending.length} ${pending.length === 1 ? "entry is" : "entries are"} saved on this device, waiting to sync`}
          </p>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">
            {!online
              ? "New cash, UPI Manual, Squad, free-play and payout entries are queued with their original request ID and time. They replay automatically when the connection returns."
              : "Each queued entry keeps its original request ID, so replaying can never create a duplicate sale."}
          </p>
        </div>
        {online && pending.length > 0 ? (
          <button type="button" onClick={onSync} disabled={syncing} className="btn btn-primary !px-4 !py-2 !text-[13px]">
            <RefreshCw className={cn("h-3.5 w-3.5", syncing && "animate-spin")} />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
        ) : null}
      </div>

      {pending.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {pending.map((entry) => (
            <li
              key={entry.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-surface/80 px-2.5 py-1 text-[11.5px] font-semibold text-ink"
              title={`Queued ${new Date(entry.queuedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })}`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-warning-deep" />
              {entry.label}
            </li>
          ))}
        </ul>
      ) : null}

      {failed.length > 0 ? (
        <div className="mt-3 space-y-2 rounded-xl border border-coral/25 bg-surface/85 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] font-bold text-negative-deep">
              {failed.length} {failed.length === 1 ? "entry needs" : "entries need"} review — retrying alone won&apos;t fix these
            </p>
            <button
              type="button"
              onClick={onRetryFailed}
              disabled={syncing || !online}
              className="btn btn-secondary !px-3 !py-1.5 !text-[12px]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Retry all
            </button>
          </div>
          <ul className="space-y-1.5">
            {failed.map((entry) => (
              <li key={entry.id} className="flex items-start justify-between gap-2 rounded-lg bg-coral-soft/60 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-ink">{entry.label}</p>
                  <p className="text-[11.5px] leading-relaxed text-negative-deep">{entry.failed}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onDiscard(entry.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-semibold text-ink-soft transition hover:bg-surface hover:text-negative"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Discard
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
});
