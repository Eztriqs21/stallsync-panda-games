"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, FlaskConical, RefreshCw, ScrollText, Search, X } from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { outcomeStyle } from "@/components/webhooks/presets";
import { useStallLive } from "@/hooks/useStallLive";
import { apiFetch, cn, formatINR, formatIstDateTime, formatIstTime } from "@/lib/client-utils";
import type { RawLogDTO } from "@/lib/types";

const LOG_LIMIT = 300;

const FILTERS: Array<{ value: string; label: string; statKey: string; dot: string }> = [
  { value: "ALL", label: "All", statKey: "total", dot: "bg-ink" },
  { value: "ACCEPTED", label: "Accepted", statKey: "accepted", dot: "bg-positive" },
  { value: "DUPLICATE", label: "Duplicate", statKey: "duplicate", dot: "bg-warning-deep" },
  { value: "IGNORED", label: "Ignored", statKey: "ignored", dot: "bg-ink-faint" },
  { value: "REJECTED", label: "Rejected", statKey: "rejected", dot: "bg-negative" },
  { value: "ERROR", label: "Error", statKey: "error", dot: "bg-negative-deep" },
];

interface LogsClientProps {
  initialLogs: RawLogDTO[];
  initialStats: Record<string, number>;
  generatedAt: string;
}

function matchesQuery(log: RawLogDTO, tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const haystack = [
    log.rawTitle,
    log.rawText,
    log.reason,
    log.outcome,
    log.parsedPayer,
    log.parsedUtr,
    log.txId,
    log.source,
    log.requestId,
    log.parsedAmount !== null ? String(log.parsedAmount) : "",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function TraceCell({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-faint">{label}</dt>
      <dd className="mt-0.5 break-words text-[12px] leading-snug text-ink">{children}</dd>
    </div>
  );
}

interface LogRowProps {
  log: RawLogDTO;
  expanded: boolean;
  onToggle: (id: number) => void;
}

function sameLogRow(prev: LogRowProps, next: LogRowProps): boolean {
  if (prev.expanded !== next.expanded || prev.onToggle !== next.onToggle) return false;
  const a = prev.log;
  const b = next.log;
  return (
    a.id === b.id &&
    a.createdAt === b.createdAt &&
    a.outcome === b.outcome &&
    a.reason === b.reason &&
    a.source === b.source &&
    a.rawTitle === b.rawTitle &&
    a.rawText === b.rawText &&
    a.parsedAmount === b.parsedAmount &&
    a.parsedUtr === b.parsedUtr &&
    a.parsedPayer === b.parsedPayer &&
    a.txId === b.txId &&
    a.requestId === b.requestId
  );
}

const LogRow = memo(function LogRow({ log, expanded, onToggle }: LogRowProps) {
  const reasonDiffers = log.reason !== log.outcome;
  const hasParsed = log.parsedAmount !== null || log.parsedUtr || log.parsedPayer;

  return (
    <li className={cn("transition", !expanded && "cv-row", expanded && "bg-surface-2/60")}>
      <button
        type="button"
        onClick={() => onToggle(log.id)}
        aria-expanded={expanded}
        className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-surface-2/60 focus-visible:bg-surface-2/70 focus-visible:outline-none sm:px-5"
      >
        <span className={cn("chip mt-0.5 shrink-0 !px-2 !py-0.5 !text-[10px]", outcomeStyle(log.outcome))}>
          {log.outcome}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-display text-[14px] font-bold leading-tight text-ink">
              {log.rawTitle || log.source || "Webhook call"}
            </span>
            {reasonDiffers ? (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-soft ring-1 ring-line/70">
                {log.reason}
              </span>
            ) : null}
            {log.source ? (
              <span className="text-[11px] font-medium text-ink-faint">via {log.source}</span>
            ) : null}
          </span>

          <span className="mt-1 line-clamp-2 block text-[12.5px] leading-relaxed text-ink-soft">
            {log.rawText || <span className="italic text-ink-faint">No notification text</span>}
          </span>

          {hasParsed || log.txId ? (
            <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] leading-none text-ink-soft">
              {log.parsedAmount !== null ? (
                <span className="font-display text-[12.5px] font-bold text-ink-deep">{formatINR(log.parsedAmount)}</span>
              ) : null}
              {log.parsedUtr ? (
                <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10.5px] text-ink-soft ring-1 ring-line/70">
                  UTR {log.parsedUtr}
                </span>
              ) : null}
              {log.parsedPayer ? <span className="font-semibold text-ink-soft">{log.parsedPayer}</span> : null}
              {log.txId ? <span className="font-mono text-[10.5px] text-ink-faint">{log.txId}</span> : null}
            </span>
          ) : null}
        </span>

        <span className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5">
          <RelativeTime iso={log.createdAt} className="whitespace-nowrap text-[11.5px] font-medium text-ink-faint" />
          <ChevronDown
            className={cn("h-4 w-4 text-ink-faint transition-transform", expanded && "rotate-180")}
            aria-hidden="true"
          />
        </span>
      </button>

      {expanded ? (
        <div className="border-t border-line/60 px-4 pb-4 pt-3.5 motion-safe:animate-fade-up sm:px-5">
          <div className="grid gap-3 lg:grid-cols-2">
            {/* Raw notification */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-soft">Raw notification</p>
                {log.rawText ? <CopyButton text={log.rawText} label="Copy text" className="!py-0.5 !text-[10.5px]" /> : null}
              </div>
              <div className="mt-1.5 rounded-2xl border border-line/80 bg-surface p-3">
                {log.rawTitle ? <p className="text-[11.5px] font-bold text-ink">{log.rawTitle}</p> : null}
                <p className="mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-ink-soft">
                  {log.rawText || "—"}
                </p>
              </div>
              <p className="mt-2 text-[10.5px] text-ink-faint">
                Log #{log.id} · stored verbatim for audit, never edited or deleted
              </p>
            </div>

            {/* Parsed & trace */}
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-soft">Parsed &amp; trace</p>
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-2xl border border-line/80 bg-surface p-3">
                <TraceCell label="Amount">
                  <span className="font-display text-[13px] font-bold">
                    {log.parsedAmount !== null ? formatINR(log.parsedAmount) : "—"}
                  </span>
                </TraceCell>
                <TraceCell label="Outcome">
                  <span className={cn("chip !px-2 !py-0.5 !text-[10px]", outcomeStyle(log.outcome))}>{log.outcome}</span>
                </TraceCell>
                <TraceCell label="UTR">
                  <span className="break-all font-mono text-[11.5px]">{log.parsedUtr ?? "—"}</span>
                </TraceCell>
                <TraceCell label="Payer">
                  <span className="font-semibold">{log.parsedPayer ?? "—"}</span>
                </TraceCell>
                <TraceCell label="Reason">
                  <span className="break-all font-mono text-[11px] font-semibold">{log.reason}</span>
                </TraceCell>
                <TraceCell label="Source">{log.source ?? "—"}</TraceCell>
                <TraceCell label="Transaction ID">
                  <span className="break-all font-mono text-[11px]">{log.txId ?? "—"}</span>
                </TraceCell>
                <TraceCell label="Request ID">
                  <span className="break-all font-mono text-[11px]">{log.requestId ?? "—"}</span>
                </TraceCell>
                <TraceCell label="Logged at (IST)" wide>
                  {formatIstDateTime(log.createdAt)}
                </TraceCell>
              </dl>
            </div>
          </div>
        </div>
      ) : null}
    </li>
  );
}, sameLogRow);

export function LogsClient({ initialLogs, initialStats, generatedAt }: LogsClientProps) {
  const [logs, setLogs] = useState<RawLogDTO[]>(initialLogs);
  const [stats, setStats] = useState<Record<string, number>>(initialStats);
  const [outcome, setOutcome] = useState("ALL");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [loadedAt, setLoadedAt] = useState(generatedAt);

  const outcomeRef = useRef(outcome);
  outcomeRef.current = outcome;
  const seqRef = useRef(0);
  const sigRef = useRef<string | null>(null);
  if (sigRef.current === null) sigRef.current = JSON.stringify({ logs: initialLogs, stats: initialStats });

  const refresh = useCallback(async (showSpinner = false) => {
    const seq = ++seqRef.current;
    if (showSpinner) setRefreshing(true);
    try {
      const params = new URLSearchParams({ limit: String(LOG_LIMIT) });
      if (outcomeRef.current !== "ALL") params.set("outcome", outcomeRef.current);
      const data = await apiFetch<{ logs: RawLogDTO[]; stats: Record<string, number>; generatedAt: string }>(
        `/api/logs?${params.toString()}`,
      );
      if (seq !== seqRef.current) return;
      const sig = JSON.stringify({ logs: data.logs, stats: data.stats });
      if (sig !== sigRef.current) {
        sigRef.current = sig;
        setLogs(data.logs);
        setStats(data.stats);
      }
      // Only re-render for a new "updated at" minute — memoized rows skip the rest.
      setLoadedAt((current) =>
        current !== data.generatedAt && formatIstTime(current) !== formatIstTime(data.generatedAt)
          ? data.generatedAt
          : current,
      );
    } catch {
      // Keep the last good snapshot; the shell live indicator covers connectivity.
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }, []);

  // Refetch the slice whenever the outcome filter changes (initial data comes from the server).
  const appliedOutcomeRef = useRef(outcome);
  useEffect(() => {
    if (appliedOutcomeRef.current === outcome) return;
    appliedOutcomeRef.current = outcome;
    void refresh(true);
  }, [outcome, refresh]);

  // Throttle live refreshes so bursts collapse into a single request.
  const timerRef = useRef<number | null>(null);
  const lastAtRef = useRef(0);
  const scheduleRefresh = useCallback(() => {
    if (timerRef.current !== null) return;
    const run = () => {
      timerRef.current = null;
      lastAtRef.current = Date.now();
      void refresh();
    };
    const elapsed = Date.now() - lastAtRef.current;
    if (elapsed >= 250) run();
    else timerRef.current = window.setTimeout(run, 250 - elapsed);
  }, [refresh]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useStallLive((event) => {
    if (event.type === "log" || event.type === "poll" || event.type === "focus" || event.type === "reconnect") {
      scheduleRefresh();
    }
  });

  const tokens = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const filtered = useMemo(() => logs.filter((log) => matchesQuery(log, tokens)), [logs, tokens]);
  const filteredCount = filtered.length;

  const toggleRow = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  function clearFilters() {
    setOutcome("ALL");
    setQuery("");
  }

  return (
    <div className="motion-safe:animate-fade-up">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-soft">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-50 motion-safe:animate-live-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
            </span>
            Webhook audit trail
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-black tracking-[-0.035em] text-ink sm:text-[34px]">Raw webhook logs</h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            Every notification the stall phone forwards is stored verbatim — accepted, duplicate, ignored, rejected or
            errored. Nothing is deleted, so anyone reviewing the stall can retrace exactly what the parser saw.
          </p>
        </div>
        <Link href="/webhooks" className="btn btn-secondary !px-4 !py-2.5 !text-[13px]">
          <FlaskConical className="h-3.5 w-3.5 text-ink" /> Open simulator
        </Link>
      </header>

      <section className="card overflow-hidden" aria-label="Raw webhook logs">
        <div className="border-b border-line/80 px-4 pb-3.5 pt-4 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                <ScrollText className="h-[18px] w-[18px]" strokeWidth={2.3} />
              </span>
              <div>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">All raw alerts</h2>
                <p className="text-[11.5px] text-ink-soft">
                  Latest {LOG_LIMIT} shown · updated {formatIstTime(loadedAt)} IST · auto-refreshes live
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-bold tabular-nums text-ink-soft">
                {filteredCount}
                {filteredCount !== logs.length ? ` / ${logs.length}` : ""} shown
              </span>
              <button
                type="button"
                onClick={() => void refresh(true)}
                disabled={refreshing}
                aria-label="Refresh logs"
                title="Refresh logs"
                className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:border-ink/25 hover:bg-surface-2 hover:text-ink disabled:opacity-60"
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              </button>
            </div>
          </div>

          <div className="mt-3.5 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div
              className="scroll-slim -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
              role="group"
              aria-label="Filter logs by outcome"
            >
              {FILTERS.map((filter) => {
                const active = outcome === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setOutcome(filter.value)}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30",
                      active
                        ? "border-ink bg-ink text-primary shadow-sm shadow-ink/15"
                        : "border-line bg-surface text-ink-soft hover:border-ink/25 hover:bg-surface-2 hover:text-ink",
                    )}
                  >
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        active && filter.value === "ALL" ? "bg-primary" : filter.dot,
                        active && "ring-2 ring-white/30",
                      )}
                    />
                    {filter.label}
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-px text-[10.5px] font-bold tabular-nums",
                        active ? "bg-white/10 text-primary" : "bg-surface-2 text-ink-soft",
                      )}
                    >
                      {stats[filter.statKey] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative lg:w-80">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                type="text"
                inputMode="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                maxLength={120}
                placeholder="Search text, UTR, payer, Tx ID, reason…"
                aria-label="Search raw logs"
                autoComplete="off"
                spellCheck={false}
                className="input !py-2 !pl-9 !pr-9 !text-[16px] sm:!text-[13px]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-ink-faint transition hover:bg-surface-2 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-ink-faint">
              <ScrollText className="h-6 w-6" />
            </span>
            <p className="mt-3 font-display text-base font-bold text-ink">
              {logs.length === 0 && outcome === "ALL" ? "No webhook calls yet" : "No logs match these filters"}
            </p>
            <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
              {logs.length === 0 && outcome === "ALL"
                ? "Send a preset from the webhook simulator — or wait for the first UPI notification from the stall phone — and every detail will be logged right here."
                : "Try another outcome chip or clear the search to see all recorded alerts."}
            </p>
            {logs.length === 0 && outcome === "ALL" ? (
              <Link href="/webhooks" className="btn btn-primary mt-4 !py-2 !text-[12.5px]">
                <FlaskConical className="h-3.5 w-3.5 text-ink" /> Open webhook simulator
              </Link>
            ) : (
              <button type="button" onClick={clearFilters} className="btn btn-secondary mt-4 !py-2 !text-[12.5px]">
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {filtered.map((log) => (
              <LogRow key={log.id} log={log} expanded={expanded.has(log.id)} onToggle={toggleRow} />
            ))}
          </ul>
        )}

        {filtered.length > 0 ? (
          <div className="flex flex-col items-start justify-between gap-1.5 border-t border-line/80 bg-surface-2/50 px-4 py-3 text-[11.5px] text-ink-soft sm:flex-row sm:items-center sm:px-5">
            <span>Tap any row to inspect the raw text, parsed fields and trace IDs · times in IST</span>
            <span>Raw alerts are never deleted — voiding a sale keeps its original log</span>
          </div>
        ) : null}
      </section>
    </div>
  );
}
