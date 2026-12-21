"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

export interface LiveEvent {
  type: string;
  at?: string;
  [key: string]: unknown;
}

type LiveListener = (event: LiveEvent) => void;

/**
 * One EventSource per browser tab, shared by every useStallLive consumer.
 * The shell keeps a consumer mounted for the whole session, so navigating
 * between pages reuses the open stream instead of reconnecting.
 *
 * - Reconnects automatically with a `reconnect` event after an error.
 * - Falls back to 4-second polling only while disconnected AND the tab is visible.
 * - Dispatches one shared `focus` event when the tab is brought back.
 *
 * On serverless hosts (Vercel) set NEXT_PUBLIC_DISABLE_LIVE_STREAM=1 at build time:
 * in-memory pub/sub is not shared between instances, so the hook skips the stream
 * and polls every 4 seconds while the tab is visible (the same fallback path).
 */
const STREAM_DISABLED = process.env.NEXT_PUBLIC_DISABLE_LIVE_STREAM === "1";

const eventListeners = new Set<LiveListener>();
const connectionListeners = new Set<() => void>();

let source: EventSource | null = null;
let connected = false;
let hadError = false;
let consumerCount = 0;
let pollTimer: number | null = null;
let teardownTimer: number | null = null;
let globalListenersInstalled = false;

const POLL_MS = 4_000;
const TEARDOWN_DELAY_MS = 150;

function emit(event: LiveEvent): void {
  for (const listener of eventListeners) {
    try {
      listener(event);
    } catch {
      // One broken consumer must never stop the shared stream for the others.
    }
  }
}

function setConnected(next: boolean): void {
  if (connected === next) return;
  connected = next;
  for (const listener of connectionListeners) {
    try {
      listener();
    } catch {
      // Ignore broken store subscribers.
    }
  }
}

function syncPolling(): void {
  const shouldPoll =
    consumerCount > 0 &&
    (STREAM_DISABLED || !connected) &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible";
  if (shouldPoll) {
    if (pollTimer === null) {
      pollTimer = window.setInterval(() => emit({ type: "poll" }), POLL_MS);
    }
  } else if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function connect(): void {
  if (STREAM_DISABLED || source || typeof window === "undefined" || typeof EventSource === "undefined") return;
  const es = new EventSource("/api/stream");
  source = es;

  es.onopen = () => {
    if (source !== es) return;
    setConnected(true);
    if (hadError) {
      hadError = false;
      emit({ type: "reconnect" });
    }
    syncPolling();
  };

  es.onmessage = (event) => {
    if (source !== es) return;
    try {
      const parsed = JSON.parse(event.data) as LiveEvent;
      if (parsed && parsed.type && parsed.type !== "ping") emit(parsed);
    } catch {
      // Ignore keep-alive / malformed frames.
    }
  };

  es.onerror = () => {
    if (source !== es) return;
    hadError = true;
    setConnected(false);
    syncPolling();
  };
}

function disconnect(): void {
  if (source) {
    source.close();
    source = null;
  }
  hadError = false;
  setConnected(false);
  syncPolling();
}

function handleFocusOrVisibility(): void {
  if (typeof document === "undefined") return;
  if (document.visibilityState === "visible" && consumerCount > 0) {
    // Browsers permanently close an EventSource after some proxy errors — revive it on return.
    if (!STREAM_DISABLED) {
      if (source && source.readyState === 2) {
        source.close();
        source = null;
      }
      if (!source) connect();
    }
    emit({ type: "focus" });
  }
  syncPolling();
}

function installGlobalListeners(): void {
  if (globalListenersInstalled || typeof window === "undefined") return;
  globalListenersInstalled = true;
  window.addEventListener("focus", handleFocusOrVisibility);
  document.addEventListener("visibilitychange", handleFocusOrVisibility);
}

function addConsumer(listener: LiveListener): () => void {
  consumerCount += 1;
  eventListeners.add(listener);
  if (teardownTimer !== null) {
    window.clearTimeout(teardownTimer);
    teardownTimer = null;
  }
  installGlobalListeners();
  connect();
  syncPolling();

  return () => {
    consumerCount = Math.max(0, consumerCount - 1);
    eventListeners.delete(listener);
    if (consumerCount > 0) return;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    // Delay teardown slightly so route transitions / StrictMode remounts reuse the open stream.
    if (teardownTimer === null) {
      teardownTimer = window.setTimeout(() => {
        teardownTimer = null;
        if (consumerCount === 0) disconnect();
      }, TEARDOWN_DELAY_MS);
    }
  };
}

function subscribeConnection(listener: () => void): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

function getConnectedSnapshot(): boolean {
  return connected;
}

function getConnectedServerSnapshot(): boolean {
  return false;
}

export function useStallLive(onEvent: (event: LiveEvent) => void): { connected: boolean } {
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    const listener: LiveListener = (event) => callbackRef.current(event);
    return addConsumer(listener);
  }, []);

  const isConnected = useSyncExternalStore(subscribeConnection, getConnectedSnapshot, getConnectedServerSnapshot);
  return { connected: isConnected };
}
