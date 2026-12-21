"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { useOfflineQueue, type QueuedEntry } from "@/hooks/useOfflineQueue";
import { useStallLive } from "@/hooks/useStallLive";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, formatIstDate, isNetworkError } from "@/lib/client-utils";
import type { DashboardResponse, GameDTO, TransactionDTO } from "@/lib/types";
import { FreePlayModal } from "./FreePlayModal";
import { KpiStrip } from "./KpiStrip";
import { Ledger } from "./Ledger";
import { OfflineBanner } from "./OfflineBanner";
import { PayoutModal } from "./PayoutModal";
import { QuickEntry } from "./QuickEntry";
import { SquadShortcut } from "./SquadShortcut";
import type { SubmitEntry } from "./types";
import { VoidModal } from "./VoidModal";

const DEFAULT_LIMIT = 100;

type DashboardPayload = Omit<DashboardResponse, "ok">;

/** Everything the register renders — `generatedAt` is deliberately ignored so identical snapshots don't re-render. */
function dashboardSignature(d: DashboardPayload): string {
  return JSON.stringify({
    stall: d.stall,
    summary: d.summary,
    filters: d.filters,
    transactions: d.transactions,
  });
}

interface PosClientProps {
  initialDashboard: DashboardResponse;
  initialGames: GameDTO[];
}

export function PosClient({ initialDashboard, initialGames }: PosClientProps) {
  const toast = useToast();
  const [games, setGames] = useState<GameDTO[]>(initialGames);
  const [dashboard, setDashboard] = useState<DashboardResponse>(initialDashboard);
  const [filterMode, setFilterMode] = useState("ALL");
  const [includeVoided, setIncludeVoided] = useState(false);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);
  const [refreshing, setRefreshing] = useState(false);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [freeOpen, setFreeOpen] = useState(false);
  const [voidTx, setVoidTx] = useState<TransactionDTO | null>(null);

  // Keep the latest filters in a ref so SSE/poll callbacks always fetch the right slice.
  const filterRef = useRef({ mode: filterMode, includeVoided, limit });
  filterRef.current = { mode: filterMode, includeVoided, limit };
  const seqRef = useRef(0);

  // Signatures let us skip state updates when a poll returns the same snapshot.
  const dashboardSigRef = useRef<string | null>(null);
  if (dashboardSigRef.current === null) dashboardSigRef.current = dashboardSignature(initialDashboard);
  const gamesSigRef = useRef<string | null>(null);
  if (gamesSigRef.current === null) gamesSigRef.current = JSON.stringify(initialGames);

  const refreshDashboard = useCallback(async (showSpinner = false) => {
    const seq = ++seqRef.current;
    if (showSpinner) setRefreshing(true);
    try {
      const { mode, includeVoided: withVoided, limit: currentLimit } = filterRef.current;
      const params = new URLSearchParams({ limit: String(currentLimit) });
      if (mode !== "ALL") params.set("mode", mode);
      if (withVoided) params.set("includeVoided", "true");
      const data = await apiFetch<DashboardPayload>(`/api/dashboard?${params.toString()}`);
      if (seq !== seqRef.current) return;
      const sig = dashboardSignature(data);
      if (sig === dashboardSigRef.current) return;
      dashboardSigRef.current = sig;
      setDashboard({ ...data, ok: true });
    } catch {
      // Keep the last good snapshot; the offline banner + shell indicator cover connectivity.
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }, []);

  // Refetch when the ledger filter slice changes. The first run already matches the server render
  // (and is skipped so StrictMode's double effect never fires a duplicate request).
  const appliedFilterRef = useRef<{ mode: string; includeVoided: boolean; limit: number } | null>(null);
  useEffect(() => {
    const next = { mode: filterMode, includeVoided, limit };
    const prev = appliedFilterRef.current;
    if (prev && prev.mode === next.mode && prev.includeVoided === next.includeVoided && prev.limit === next.limit) {
      return;
    }
    appliedFilterRef.current = next;
    if (prev === null) return;
    void refreshDashboard(true);
  }, [filterMode, includeVoided, limit, refreshDashboard]);

  // Menu edits made in Games & Setup show up when the cashier returns to this tab.
  const gamesSeqRef = useRef(0);
  const refreshGames = useCallback(async () => {
    const seq = ++gamesSeqRef.current;
    try {
      const data = await apiFetch<{ games: GameDTO[] }>("/api/games");
      if (seq !== gamesSeqRef.current) return;
      const sig = JSON.stringify(data.games);
      if (sig === gamesSigRef.current) return;
      gamesSigRef.current = sig;
      setGames(data.games);
    } catch {
      // Keep the last known menu.
    }
  }, []);

  // Throttle live refreshes so bursts (bundle + log events) collapse into one fetch.
  const lastRefreshAtRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) return;
    const run = () => {
      refreshTimerRef.current = null;
      lastRefreshAtRef.current = Date.now();
      void refreshDashboard();
    };
    const elapsed = Date.now() - lastRefreshAtRef.current;
    if (elapsed >= 200) run();
    else refreshTimerRef.current = window.setTimeout(run, 200 - elapsed);
  }, [refreshDashboard]);

  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    },
    [],
  );

  // Real-time updates over the shared SSE stream (4-second polling only if it's down).
  useStallLive((event) => {
    scheduleRefresh();
    if (event.type === "focus" || event.type === "reconnect" || event.type === "config") void refreshGames();
  });

  // Offline-first queue: entries survive reloads and replay with their original request ID + time.
  const handleSynced = useCallback(
    (entry: QueuedEntry) => {
      toast.success(`${entry.label} synced from this device.`);
      scheduleRefresh();
    },
    [toast, scheduleRefresh],
  );
  const offline = useOfflineQueue(initialDashboard.stall.id, handleSynced);
  const enqueue = offline.enqueue;

  const submitEntry: SubmitEntry = useCallback(
    async ({ endpoint, body, label }) => {
      try {
        const data = await apiFetch<Record<string, unknown>>(endpoint, { method: "POST", body: JSON.stringify(body) });
        scheduleRefresh();
        return { queued: false, data };
      } catch (error) {
        if (isNetworkError(error)) {
          enqueue({ endpoint, body, label });
          scheduleRefresh();
          return { queued: true };
        }
        throw error;
      }
    },
    [enqueue, scheduleRefresh],
  );

  const handleFilterMode = useCallback((mode: string) => {
    setFilterMode(mode);
    setLimit((current) => (current === DEFAULT_LIMIT ? current : DEFAULT_LIMIT));
  }, []);

  const handleIncludeVoided = useCallback((next: boolean) => {
    setIncludeVoided(next);
  }, []);

  const handleLoadMore = useCallback(() => {
    setLimit((current) => Math.min(500, current + 100));
  }, []);

  const handleRefresh = useCallback(() => {
    void refreshDashboard(true);
    void refreshGames();
  }, [refreshDashboard, refreshGames]);

  const openPayout = useCallback(() => setPayoutOpen(true), []);
  const closePayout = useCallback(() => setPayoutOpen(false), []);
  const openFree = useCallback(() => setFreeOpen(true), []);
  const closeFree = useCallback(() => setFreeOpen(false), []);

  const handleVoidRequest = useCallback((tx: TransactionDTO) => setVoidTx(tx), []);
  const closeVoid = useCallback(() => setVoidTx(null), []);
  const handleVoided = useCallback(() => {
    scheduleRefresh();
  }, [scheduleRefresh]);

  const headerDate = useMemo(() => formatIstDate(dashboard.generatedAt), [dashboard.generatedAt]);

  return (
    <div className="motion-safe:animate-fade-up">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-ink-soft">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-50 motion-safe:animate-live-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
            </span>
            Live register
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-black tracking-[-0.035em] text-ink sm:text-[34px]">Register &amp; ledger</h1>
          <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-ink-soft">
            Tap in cash and manual UPI in seconds. Auto-UPI credits forwarded from your phone land in the ledger on their own.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-[12px] font-semibold text-ink-soft shadow-sm">
          <CalendarDays className="h-3.5 w-3.5 text-ink" />
          {headerDate} <span className="text-ink-faint">· IST</span>
        </div>
      </header>

      <OfflineBanner
        online={offline.online}
        queue={offline.queue}
        syncing={offline.syncing}
        onSync={offline.flush}
        onRetryFailed={offline.retryFailed}
        onDiscard={offline.discard}
      />

      <KpiStrip summary={dashboard.summary} />

      <div className="grid items-start gap-4 xl:grid-cols-12 xl:gap-5">
        <div className="min-w-0 space-y-4 xl:col-span-5 xl:space-y-5">
          <QuickEntry games={games} submitEntry={submitEntry} onOpenPayout={openPayout} onOpenFree={openFree} />
          <SquadShortcut games={games} submitEntry={submitEntry} />
        </div>
        <div className="min-w-0 xl:col-span-7">
          <Ledger
            transactions={dashboard.transactions}
            games={games}
            filterMode={filterMode}
            includeVoided={includeVoided}
            limit={limit}
            refreshing={refreshing}
            onFilterMode={handleFilterMode}
            onIncludeVoided={handleIncludeVoided}
            onLoadMore={handleLoadMore}
            onRefresh={handleRefresh}
            onVoid={handleVoidRequest}
            onChanged={scheduleRefresh}
          />
        </div>
      </div>

      {/* Modals mount only while open — they reset their form state on mount. */}
      {payoutOpen ? <PayoutModal open onClose={closePayout} games={games} submitEntry={submitEntry} /> : null}
      {freeOpen ? <FreePlayModal open onClose={closeFree} games={games} submitEntry={submitEntry} /> : null}
      {voidTx ? <VoidModal tx={voidTx} onClose={closeVoid} onVoided={handleVoided} /> : null}
    </div>
  );
}
