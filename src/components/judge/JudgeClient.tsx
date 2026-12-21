"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownRight,
  ArrowUpRight,
  Ban,
  Banknote,
  CheckCircle2,
  Download,
  FileCheck2,
  Gift,
  HandCoins,
  History,
  Printer,
  QrCode,
  ReceiptText,
  RefreshCw,
  Scale,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Users,
  Wallet,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { useStallLive } from "@/hooks/useStallLive";
import { apiFetch, cn, formatINR, formatIstDateTime, modeLabel } from "@/lib/client-utils";
import type { GameDTO, StallDTO, Summary, TransactionDTO } from "@/lib/types";

interface AuditEvent {
  id: number;
  txId: string | null;
  action: string;
  detail: string;
  createdAt: string;
}

interface JudgeClientProps {
  stall: StallDTO;
  initialSummary: Summary;
  initialGeneratedAt: string;
  games: GameDTO[];
  voidedTransactions: TransactionDTO[];
  auditEvents: AuditEvent[];
  logStats: Record<string, number>;
}

const LOG_BITS: Array<{ key: string; label: string; className: string }> = [
  { key: "accepted", label: "Accepted", className: "bg-leaf text-forest" },
  { key: "duplicate", label: "Duplicate", className: "bg-berry-soft text-berry" },
  { key: "ignored", label: "Ignored", className: "bg-surface-2 text-ink-soft ring-1 ring-line" },
  { key: "rejected", label: "Rejected", className: "bg-coral-soft text-negative-deep" },
  { key: "error", label: "Error", className: "bg-negative text-white" },
];

const COUNTING_NOTES: Array<{ icon: LucideIcon; title: string; body: string; tone: string }> = [
  {
    icon: Ban,
    title: "Soft voids only — counted nowhere",
    body: "A cancelled row stays in the ledger with its reason and timestamp. It never counts as revenue, payout, paid sale or free play.",
    tone: "bg-coral-soft text-negative-deep",
  },
  {
    icon: Gift,
    title: "Free plays are not revenue",
    body: "4+1 loyalty coupons are logged at ₹0 and counted only as free plays — never as paid sales.",
    tone: "bg-berry-soft text-berry",
  },
  {
    icon: Users,
    title: "Squad bundles are real sales",
    body: "Each squad bundle is stored as separate per-friend paid sales, so revenue and payout calculations match what was collected.",
    tone: "bg-primary-pale text-ink-deep",
  },
  {
    icon: Webhook,
    title: "Auto-UPI is deduplicated",
    body: "A UTR can back only one active transaction, and identical alerts without a UTR are blocked within 90 seconds. Raw alerts are always logged.",
    tone: "bg-leaf text-forest",
  },
  {
    icon: HandCoins,
    title: "Payouts are never revenue",
    body: "Winner payouts are recorded as PAYOUT rows, shown separately and deducted from net profit. They add nothing to total revenue.",
    tone: "bg-surface-2 text-ink",
  },
];

const FALLBACK_DESCRIPTIONS: Record<string, string> = {
  Darts: "₹50–₹200 stake · 1.2× / 1.5× / 2× by score",
  Cards: "Type/Suit 1.5× · Number/Rank 3× · Exact Card 4×",
  Squad: "3 friends × per-friend stake · split into paid sales",
};

function netLabel(value: number): string {
  return value < 0 ? `−${formatINR(Math.abs(value))}` : formatINR(value);
}

function pct(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0 || value <= 0) return 0;
  return Math.round((value / total) * 1000) / 10;
}

export function JudgeClient({
  stall,
  initialSummary,
  initialGeneratedAt,
  games,
  voidedTransactions,
  auditEvents,
  logStats,
}: JudgeClientProps) {
  const router = useRouter();
  const [summary, setSummary] = useState<Summary>(initialSummary);
  const [generatedAt, setGeneratedAt] = useState(initialGeneratedAt);
  const [refreshing, setRefreshing] = useState(false);

  const summarySigRef = useRef<string | null>(null);
  if (summarySigRef.current === null) summarySigRef.current = JSON.stringify(initialSummary);

  // Keep the snapshot in sync when router.refresh() delivers fresh server props.
  useEffect(() => {
    const sig = JSON.stringify(initialSummary);
    if (sig === summarySigRef.current) return;
    summarySigRef.current = sig;
    setSummary(initialSummary);
  }, [initialSummary]);
  useEffect(() => {
    setGeneratedAt(initialGeneratedAt);
  }, [initialGeneratedAt]);

  const seqRef = useRef(0);
  const refreshSummary = useCallback(async (force = false) => {
    const seq = ++seqRef.current;
    try {
      // limit=1 keeps the poll cheap — the summary block always covers the whole stall.
      const data = await apiFetch<{ summary: Summary; generatedAt: string }>("/api/dashboard?limit=1");
      if (seq !== seqRef.current) return;
      const sig = JSON.stringify(data.summary);
      if (force || sig !== summarySigRef.current) {
        summarySigRef.current = sig;
        setSummary(data.summary);
        setGeneratedAt(data.generatedAt);
      }
    } catch {
      // Keep the last good scorecard; the shell live indicator covers connectivity.
    }
  }, []);

  // Throttle live refreshes so bursts collapse into a single summary call + server refresh.
  const lastAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const scheduleLiveRefresh = useCallback(() => {
    if (timerRef.current !== null) return;
    const run = () => {
      timerRef.current = null;
      lastAtRef.current = Date.now();
      void refreshSummary();
      router.refresh();
    };
    const elapsed = Date.now() - lastAtRef.current;
    if (elapsed >= 350) run();
    else timerRef.current = window.setTimeout(run, 350 - elapsed);
  }, [refreshSummary, router]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  // Poll fallback: the summary call is cheap; the heavier server re-render runs every 4th poll (~16s).
  const pollCountRef = useRef(0);
  useStallLive((event) => {
    if (event.type === "poll") {
      pollCountRef.current += 1;
      void refreshSummary();
      if (pollCountRef.current % 4 === 0) router.refresh();
      return;
    }
    if (
      event.type === "transaction" ||
      event.type === "log" ||
      event.type === "config" ||
      event.type === "focus" ||
      event.type === "reconnect"
    ) {
      pollCountRef.current = 0;
      scheduleLiveRefresh();
    }
  });

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshSummary(true);
      router.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  const cash = summary.cashRevenue;
  const upiAuto = summary.upiAutoRevenue;
  const upiManual = summary.upiManualRevenue;
  const total = summary.totalRevenue;
  const net = summary.netProfit;
  const netPositive = net >= 0;
  const avgSale = summary.totalPaidSales > 0 ? total / summary.totalPaidSales : 0;
  const marginPct = total > 0 ? (net / total) * 100 : 0;

  const gameMeta = useMemo(() => new Map(games.map((game) => [game.name, game])), [games]);
  const gameRows = useMemo(
    () =>
      Object.entries(summary.byGame)
        .map(([name, row]) => ({ name, ...row, net: Math.round((row.revenue - row.payouts) * 100) / 100 }))
        .filter((row) => row.sales > 0 || row.revenue > 0 || row.payouts > 0),
    [summary.byGame],
  );

  const mix = [
    {
      label: "Cash",
      note: "Handed over at the stall",
      value: cash,
      percent: pct(cash, total),
      bar: "bg-warning-deep",
      icon: Banknote,
      tile: "bg-warning-soft text-warning-deep",
    },
    {
      label: "UPI Auto",
      note: "MacroDroid webhook detections",
      value: upiAuto,
      percent: pct(upiAuto, total),
      bar: "bg-ink",
      icon: QrCode,
      tile: "bg-leaf text-forest",
    },
    {
      label: "UPI Manual",
      note: "Checked on the phone, keyed by the cashier",
      value: upiManual,
      percent: pct(upiManual, total),
      bar: "bg-info",
      icon: Smartphone,
      tile: "bg-sky-soft text-sky",
    },
  ];

  return (
    <div className="motion-safe:animate-fade-up">
      <header className="no-print mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-soft">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-50 motion-safe:animate-live-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
            </span>
            Judge &amp; audit view
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-black tracking-[-0.035em] text-ink sm:text-[34px]">Judge summary</h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            One printable scorecard for the carnival judges: money collected, prizes paid out, net position — and the paper
            trail behind every adjustment. Updates live as the stall trades.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="btn btn-secondary !px-3.5 !py-2.5 !text-[13px]"
          >
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} /> Refresh
          </button>
          <a href="/api/export/csv?includeVoided=true" className="btn btn-secondary !px-3.5 !py-2.5 !text-[13px]">
            <Download className="h-4 w-4" /> Export CSV
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn btn-primary !px-4 !py-2.5 !text-[13px]"
          >
            <Printer className="h-4 w-4 text-ink" /> Print / Save PDF
          </button>
        </div>
      </header>

      {/* ── Hero scorecard ───────────────────────────────────────────────── */}
      <section
        className="relative overflow-hidden rounded-3xl bg-ink p-5 text-white shadow-ink sm:p-7"
        aria-label="Official scorecard"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 bg-[radial-gradient(closest-side,rgba(159,232,112,0.22),transparent)]" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 bg-[radial-gradient(closest-side,rgba(159,232,112,0.12),transparent)]" />
        <div className="ticket-edge pointer-events-none absolute inset-0 opacity-45" />
        <div className="carnival-stripes pointer-events-none absolute inset-y-0 right-0 hidden w-1/3 opacity-25 sm:block" />

        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary">Official stall scorecard</p>
            <h2 className="mt-1 font-display text-[22px] font-black leading-tight tracking-[-0.025em] sm:text-[26px]">
              {stall.name}
            </h2>
            <p className="mt-1 text-[12px] font-medium text-white/60">
              Snapshot {formatIstDateTime(generatedAt)} IST · all amounts in {stall.currency} · active rows only
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-white/85">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Live ledger
          </span>
        </div>

        <div className="relative mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4">
            <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.16em] text-white/60">
              Total revenue <TrendingUp className="h-4 w-4 text-primary" />
            </p>
            <p className="mt-2 font-display text-[28px] font-black leading-none tracking-[-0.035em] tabular-nums text-primary sm:text-[32px]">
              {formatINR(total)}
            </p>
            <p className="mt-2 text-[11.5px] font-medium text-white/55">Active paid sales only</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4">
            <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.16em] text-white/60">
              Total payouts <HandCoins className="h-4 w-4 text-white/60" />
            </p>
            <p className="mt-2 font-display text-[28px] font-black leading-none tracking-[-0.035em] tabular-nums text-white sm:text-[32px]">
              <span className="text-white/45">−</span>
              {formatINR(summary.totalPayouts)}
            </p>
            <p className="mt-2 text-[11.5px] font-medium text-white/55">Paid to winners · never revenue</p>
          </div>
          <div className="rounded-2xl border border-primary/40 bg-primary/15 p-4 ring-1 ring-primary/25">
            <p className="flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.16em] text-primary">
              Net profit <Wallet className="h-4 w-4 text-primary" />
            </p>
            <p
              className={cn(
                "mt-2 font-display text-[28px] font-black leading-none tracking-[-0.035em] tabular-nums sm:text-[32px]",
                netPositive ? "text-white" : "text-negative-soft",
              )}
            >
              {netLabel(net)}
            </p>
            <p className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-semibold text-white/75">
              {netPositive ? (
                <ArrowUpRight className="h-3.5 w-3.5 text-primary" />
              ) : (
                <ArrowDownRight className="h-3.5 w-3.5 text-negative-soft" />
              )}
              {total > 0 ? `${marginPct >= 0 ? "+" : ""}${marginPct.toFixed(1)}% margin on collections` : "No paid sales recorded yet"}
            </p>
          </div>
        </div>

        <div className="relative mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { label: "Paid sales", value: String(summary.totalPaidSales), note: "Cash + UPI", icon: ReceiptText },
            { label: "Free plays", value: String(summary.freePlaysCount), note: "4+1 · ₹0 revenue", icon: Gift },
            { label: "Voided rows", value: String(summary.voidedCount), note: "Kept & excluded", icon: Ban },
            {
              label: "Avg. paid sale",
              value: summary.totalPaidSales > 0 ? formatINR(avgSale) : "—",
              note: summary.totalPaidSales > 0 ? `${formatINR(total)} ÷ ${summary.totalPaidSales}` : "No sales yet",
              icon: TrendingUp,
            },
          ].map((tile) => {
            const Icon = tile.icon;
            return (
              <div key={tile.label} className="rounded-2xl bg-white/[0.05] px-3.5 py-3 ring-1 ring-white/10">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-white/50">
                  <Icon className="h-3.5 w-3.5 text-primary" /> {tile.label}
                </p>
                <p className="mt-1.5 font-display text-[22px] font-extrabold leading-none tabular-nums text-white">{tile.value}</p>
                <p className="mt-1 text-[10.5px] font-medium text-white/45">{tile.note}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Payment mix + basis | Per-game + voided trail ────────────────── */}
      <div className="mt-4 grid items-start gap-4 sm:mt-5 xl:grid-cols-12 xl:gap-5">
        <div className="min-w-0 space-y-4 xl:col-span-4 xl:space-y-5">
          {/* Payment mix */}
          <section className="card overflow-hidden print:!break-inside-avoid" aria-label="Payment mix">
            <div className="border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Money in</p>
              <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Payment mix</h2>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <div className="flex h-3.5 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line/70" aria-hidden="true">
                {total > 0 ? (
                  <>
                    <span className="h-full bg-warning-deep" style={{ width: `${pct(cash, total)}%` }} />
                    <span className="h-full bg-ink" style={{ width: `${pct(upiAuto, total)}%` }} />
                    <span className="h-full bg-info" style={{ width: `${pct(upiManual, total)}%` }} />
                  </>
                ) : null}
              </div>

              <dl className="mt-4 space-y-4">
                {mix.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.label} className="flex items-start gap-3">
                      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", item.tile)}>
                        <Icon className="h-4 w-4" strokeWidth={2.3} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <dt className="text-[13px] font-bold text-ink">{item.label}</dt>
                          <dd className="font-display text-[15px] font-bold tabular-nums text-ink">{formatINR(item.value)}</dd>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                            <span
                              className={cn("block h-full rounded-full", item.bar)}
                              style={{ width: `${item.percent}%` }}
                            />
                          </div>
                          <span className="w-11 text-right text-[11px] font-bold tabular-nums text-ink-soft">
                            {item.percent}%
                          </span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-ink-soft">{item.note}</p>
                      </div>
                    </div>
                  );
                })}
              </dl>

              <div className="mt-4 flex items-center justify-between rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[12.5px]">
                <span className="font-semibold text-ink-soft">
                  UPI subtotal <span className="font-normal text-ink-faint">(auto + manual)</span>
                </span>
                <span className="font-display font-bold tabular-nums text-ink">{formatINR(summary.upiRevenue)}</span>
              </div>
            </div>
          </section>

          {/* Basis of preparation + webhook feed health */}
          <section className="card overflow-hidden" aria-label="Basis of preparation">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-ink text-primary">
                <Scale className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Basis of preparation</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">How these numbers are counted</h2>
              </div>
            </div>
            <ul className="space-y-3.5 px-4 py-4 sm:px-5">
              {COUNTING_NOTES.map((note) => {
                const Icon = note.icon;
                return (
                  <li key={note.title} className="flex gap-3">
                    <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-xl", note.tone)}>
                      <Icon className="h-4 w-4" strokeWidth={2.2} />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold leading-snug text-ink">{note.title}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-ink-soft">{note.body}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-line/80 bg-surface-2/50 px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-soft">Webhook feed health</p>
                <span className="text-[11px] font-semibold text-ink-soft">{logStats.total ?? 0} raw alerts logged</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {LOG_BITS.map((bit) => (
                  <span
                    key={bit.key}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                      bit.className,
                    )}
                  >
                    {bit.label} <span className="tabular-nums">{logStats[bit.key] ?? 0}</span>
                  </span>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="min-w-0 space-y-4 xl:col-span-8 xl:space-y-5">
          {/* Per-game breakdown */}
          <section className="card overflow-hidden" aria-label="Per-game breakdown">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                  <ReceiptText className="h-5 w-5" strokeWidth={2.2} />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">By game</p>
                  <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Per-game breakdown</h2>
                </div>
              </div>
              <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-bold text-ink-soft">
                {gameRows.length} active {gameRows.length === 1 ? "line" : "lines"}
              </span>
            </div>

            {gameRows.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="font-display text-[15px] font-bold text-ink">Nothing sold yet</p>
                <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
                  Record a sale in the register or send a preset from the webhook simulator — this table fills in automatically.
                </p>
              </div>
            ) : (
              <div className="scroll-slim overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-line/80 bg-surface-2/70 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                      <th scope="col" className="px-4 py-2.5 sm:px-5">
                        Game
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right">
                        Paid sales
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right">
                        Revenue
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right">
                        Payouts
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-right sm:px-5">
                        Net
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60 text-[13px]">
                    {gameRows.map((row) => {
                      const meta = gameMeta.get(row.name);
                      const sub =
                        row.name === "Unassigned"
                          ? "Auto-UPI credit awaiting assignment in the register"
                          : meta?.isSquadBundle
                            ? `Squad ×${meta.bundleCount} · ${formatINR(meta.defaultAmount)} per friend, logged as separate sales`
                            : meta && !meta.active
                              ? "Inactive game — history kept for audit"
                              : (meta?.description || FALLBACK_DESCRIPTIONS[row.name] || "");
                      return (
                        <tr key={row.name} className="align-middle">
                          <td className="px-4 py-3 sm:px-5">
                            <p className="font-display text-[14px] font-bold leading-tight text-ink">{row.name}</p>
                            {sub ? (
                              <p className="mt-0.5 line-clamp-2 max-w-[240px] text-[11.5px] leading-snug text-ink-soft">{sub}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums text-ink">{row.sales}</td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-ink">
                            {formatINR(row.revenue)}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-ink-soft">
                            {row.payouts > 0 ? `−${formatINR(row.payouts)}` : formatINR(0)}
                          </td>
                          <td
                            className={cn(
                              "whitespace-nowrap px-4 py-3 text-right font-display text-[14px] font-extrabold tabular-nums sm:px-5",
                              row.net < 0 ? "text-negative-deep" : "text-ink",
                            )}
                          >
                            {netLabel(row.net)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-ink/20 bg-surface-2/70 font-display font-extrabold text-ink">
                      <td className="px-4 py-3 sm:px-5">
                        <span className="text-[13px]">Total</span>
                        <span className="ml-2 hidden text-[10.5px] font-medium text-ink-soft sm:inline">
                          voided rows excluded
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{summary.totalPaidSales}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatINR(total)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-soft">
                        {summary.totalPayouts > 0 ? `−${formatINR(summary.totalPayouts)}` : formatINR(0)}
                      </td>
                      <td
                        className={cn(
                          "whitespace-nowrap px-4 py-3 text-right tabular-nums sm:px-5",
                          netPositive ? "text-ink" : "text-negative-deep",
                        )}
                      >
                        {netLabel(net)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            <p className="border-t border-line/80 bg-surface-2/40 px-4 py-2.5 text-[11.5px] leading-relaxed text-ink-soft sm:px-5">
              {summary.freePlaysCount > 0
                ? `${summary.freePlaysCount} free ${summary.freePlaysCount === 1 ? "play" : "plays"} recorded at ₹0 — never counted as paid sales or revenue. `
                : ""}
              {summary.voidedCount > 0
                ? `${summary.voidedCount} voided ${summary.voidedCount === 1 ? "row is" : "rows are"} kept in the audit trail below but excluded from every total.`
                : "Voiding a row never deletes it — it stays on the ledger and is excluded from totals."}
            </p>
          </section>

          {/* Voided audit trail */}
          <section className="card overflow-hidden print:!break-inside-auto" aria-label="Voided transactions">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-coral-soft text-negative-deep">
                  <Ban className="h-5 w-5" strokeWidth={2.2} />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Soft voids only</p>
                  <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Voided audit trail</h2>
                </div>
              </div>
              <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-bold text-ink-soft">
                {voidedTransactions.length} voided · excluded from totals
              </span>
            </div>

            {voidedTransactions.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-5 py-10 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-leaf text-forest">
                  <CheckCircle2 className="h-5 w-5" strokeWidth={2.2} />
                </span>
                <p className="mt-3 font-display text-[15px] font-bold text-ink">No voided transactions</p>
                <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
                  Every row recorded at this stall is active and counted. If a mistake is ever voided, it will appear here with
                  its reason — never deleted.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-line/70">
                {voidedTransactions.map((tx) => (
                  <li key={tx.txId} className="cv-row px-4 py-3.5 sm:px-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-display text-[14.5px] font-bold leading-tight text-ink">
                          {tx.gameName}
                          {tx.variantName ? (
                            <span className="ml-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-semibold text-ink-soft ring-1 ring-line/70">
                              {tx.variantName}
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-0.5 text-[12px] text-ink-soft">
                          {tx.payer || "Walk-in"} · {modeLabel(tx.mode)} · <span className="font-mono text-[10.5px]">{tx.txId}</span>
                        </p>
                      </div>
                      <p className="shrink-0 font-display text-[16px] font-bold tabular-nums text-ink-faint line-through decoration-coral/70 decoration-2">
                        {formatINR(tx.amount)}
                      </p>
                    </div>
                    <p className="mt-1.5 rounded-xl bg-coral-soft/70 px-3 py-2 text-[12.5px] leading-relaxed text-negative-deep">
                      <span className="font-bold">Reason:</span> {tx.voidReason || "No reason recorded"}
                    </p>
                    <p className="mt-1.5 text-[11px] text-ink-faint">
                      Sold {formatIstDateTime(tx.createdAt)} · voided{" "}
                      <RelativeTime iso={tx.voidedAt ?? tx.createdAt} className="font-semibold text-ink-soft" />
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* ── Audit events timeline ────────────────────────────────────────── */}
      <section className="card mt-4 overflow-hidden sm:mt-5 print:!break-inside-auto" aria-label="Audit events">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-berry-soft text-berry">
              <History className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Change log</p>
              <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Audit events</h2>
            </div>
          </div>
          <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] font-bold text-ink-soft">
            {auditEvents.length} latest {auditEvents.length === 1 ? "event" : "events"}
          </span>
        </div>

        {auditEvents.length === 0 ? (
          <p className="px-5 py-9 text-center text-[13px] leading-relaxed text-ink-soft">
            No voids or game reassignments yet — the ledger is untouched.
          </p>
        ) : (
          <ol className="px-4 py-4 sm:px-5">
            {auditEvents.map((event, index) => {
              const isVoid = event.action === "TX_VOIDED";
              const isAssign = event.action === "GAME_ASSIGNED";
              return (
                <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < auditEvents.length - 1 ? (
                    <span
                      className="absolute left-[13px] top-8 h-[calc(100%-1.75rem)] w-px bg-line"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={cn(
                      "relative z-10 mt-0.5 grid h-[27px] w-[27px] shrink-0 place-items-center rounded-full ring-4 ring-surface",
                      isVoid ? "bg-coral-soft text-coral" : "bg-sky-soft text-sky",
                    )}
                  >
                    {isVoid ? (
                      <Ban className="h-3.5 w-3.5" strokeWidth={2.3} />
                    ) : (
                      <FileCheck2 className="h-3.5 w-3.5" strokeWidth={2.3} />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-display text-[13.5px] font-bold leading-snug text-ink">
                        {isVoid ? "Transaction voided" : isAssign ? "Game assigned" : event.action}
                      </span>
                      {event.txId ? (
                        <span className="font-mono text-[10.5px] text-ink-faint">{event.txId}</span>
                      ) : null}
                      <RelativeTime
                        iso={event.createdAt}
                        className="ml-auto whitespace-nowrap text-[11px] font-medium text-ink-faint"
                      />
                    </div>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">{event.detail}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* Print-only footer */}
      <p className="mt-6 hidden text-center text-[11px] text-ink-soft print:block">
        {stall.name} · StallSync judge summary · snapshot {formatIstDateTime(generatedAt)} IST · all amounts in{" "}
        {stall.currency} · voided rows excluded from every total
      </p>
    </div>
  );
}
