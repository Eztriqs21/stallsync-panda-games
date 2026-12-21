"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isNetworkError } from "@/lib/client-utils";

export interface QueuedEntry {
  id: string;
  endpoint: string;
  body: Record<string, unknown>;
  label: string;
  queuedAt: string;
  failed?: string;
}

interface EnqueueInput {
  endpoint: string;
  body: Record<string, unknown>;
  label: string;
}

/**
 * Offline-first queue for manual entries. Each entry keeps its original
 * clientRequestId + clientCreatedAt so replaying after reconnect is fully
 * idempotent and the ledger keeps the real sale time.
 */
export function useOfflineQueue(stallId: string, onSynced: (entry: QueuedEntry, response: Record<string, unknown>) => void) {
  const storageKey = `stallsync_offline_queue_${stallId}`;
  const [queue, setQueue] = useState<QueuedEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const flushingRef = useRef(false);
  const queueRef = useRef<QueuedEntry[]>([]);
  const syncedRef = useRef(onSynced);
  syncedRef.current = onSynced;

  const persist = useCallback(
    (next: QueuedEntry[]) => {
      queueRef.current = next;
      setQueue(next);
      try {
        if (next.length === 0) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Storage may be unavailable in private mode; in-memory queue still works.
      }
    },
    [storageKey],
  );

  // Load persisted queue + connectivity listeners.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as QueuedEntry[]) : [];
      const valid = Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.id === "string" && typeof e.endpoint === "string" && e.body) : [];
      queueRef.current = valid;
      setQueue(valid);
    } catch {
      queueRef.current = [];
      setQueue([]);
    }
    setLoaded(true);
    const updateOnline = () => setOnline(navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, [storageKey]);

  const enqueue = useCallback(
    (input: EnqueueInput): QueuedEntry => {
      const entry: QueuedEntry = {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        endpoint: input.endpoint,
        body: input.body,
        label: input.label,
        queuedAt: new Date().toISOString(),
      };
      persist([...queueRef.current, entry]);
      return entry;
    },
    [persist],
  );

  const discard = useCallback(
    (id: string) => {
      persist(queueRef.current.filter((e) => e.id !== id));
    },
    [persist],
  );

  const flush = useCallback(async (): Promise<{ synced: number; failed: number; remaining: number }> => {
    if (flushingRef.current) return { synced: 0, failed: 0, remaining: queueRef.current.length };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return { synced: 0, failed: 0, remaining: queueRef.current.length };
    }
    flushingRef.current = true;
    setSyncing(true);
    let synced = 0;
    let failed = 0;
    const snapshot = [...queueRef.current];
    try {
      for (const entry of snapshot) {
        if (entry.failed) {
          failed += 1;
          continue;
        }
        try {
          const res = await fetch(entry.endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(entry.body),
          });
          let data: Record<string, unknown> = {};
          try {
            data = (await res.json()) as Record<string, unknown>;
          } catch {
            data = {};
          }
          if (res.ok) {
            persist(queueRef.current.filter((e) => e.id !== entry.id));
            synced += 1;
            syncedRef.current(entry, data);
            continue;
          }
          if (res.status >= 500 || res.status === 401 || res.status === 403) {
            // Server/transient/auth issue: keep everything and stop for now.
            failed += 1;
            break;
          }
          // A validation/conflict error will never succeed on retry alone — flag it for review.
          const message = typeof data.message === "string" ? data.message : `Rejected (${res.status})`;
          const next = queueRef.current.map((e) => (e.id === entry.id ? { ...e, failed: message } : e));
          persist(next);
          failed += 1;
        } catch {
          // Network dropped again — stop and keep remaining entries intact.
          break;
        }
      }
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
    return { synced, failed, remaining: queueRef.current.length };
  }, [persist]);

  // Auto-sync when connectivity returns and there is work waiting, and retry periodically.
  useEffect(() => {
    if (!loaded || !online) return;
    const hasWork = queue.some((e) => !e.failed);
    if (!hasWork) return;
    const timer = window.setTimeout(() => {
      void flush();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [loaded, online, queue, flush]);

  useEffect(() => {
    if (!loaded || !online) return;
    const hasWork = queue.some((e) => !e.failed);
    if (!hasWork) return;
    const interval = window.setInterval(() => {
      if (!flushingRef.current) void flush();
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loaded, online, queue, flush]);

  const retryFailed = useCallback(async () => {
    persist(queueRef.current.map((e) => ({ ...e, failed: undefined })));
    // Let state flush before attempting.
    window.setTimeout(() => void flush(), 50);
  }, [persist, flush]);

  return {
    queue,
    pending: queue.filter((e) => !e.failed).length,
    failed: queue.filter((e) => e.failed),
    online,
    loaded,
    syncing,
    enqueue,
    flush,
    discard,
    retryFailed,
  };
}

export function describeQueueError(error: unknown): string {
  if (isNetworkError(error)) return "Offline";
  return error instanceof Error ? error.message : "Unknown error";
}
