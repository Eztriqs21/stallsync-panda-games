import { memo } from "react";
import { ArrowDownRight, ArrowUpRight, Banknote, HandCoins, QrCode, ReceiptText, TrendingUp } from "lucide-react";
import { formatINR } from "@/lib/client-utils";
import type { Summary } from "@/lib/types";

function pct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return 0;
  return Math.min(100, Math.round((part / total) * 1000) / 10);
}

/** Four headline numbers from the live summary (voided rows always excluded). */
export const KpiStrip = memo(function KpiStrip({ summary }: { summary: Summary }) {
  const cashShare = pct(summary.cashRevenue, summary.totalRevenue);
  const upiShare = pct(summary.upiRevenue, summary.totalRevenue);
  const autoShareOfUpi = pct(summary.upiAutoRevenue, summary.upiRevenue);
  const manualShareOfUpi = pct(summary.upiManualRevenue, summary.upiRevenue);
  const netPositive = summary.netProfit >= 0;

  return (
    <section aria-label="Live totals" className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {/* Total revenue — the dark brand moment */}
      <article className="relative col-span-2 overflow-hidden rounded-3xl bg-ink p-5 text-white shadow-ink sm:p-6 xl:col-span-1">
        <div className="ticket-edge pointer-events-none absolute inset-0 opacity-40" />
        <div className="pointer-events-none absolute -bottom-20 -right-16 h-56 w-56 bg-[radial-gradient(closest-side,rgba(159,232,112,0.22),transparent)]" />
        <div className="relative flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/55">Total revenue</p>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-primary text-ink">
            <TrendingUp className="h-4 w-4" strokeWidth={2.4} />
          </span>
        </div>
        <p className="relative mt-4 font-display text-[32px] font-black leading-none tracking-[-0.035em] text-primary tabular-nums sm:text-[36px]">
          {formatINR(summary.totalRevenue)}
        </p>
        <div className="relative mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] font-medium text-white/65">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-white">
            <ReceiptText className="h-3 w-3 text-primary" />
            {summary.totalPaidSales} paid {summary.totalPaidSales === 1 ? "sale" : "sales"}
          </span>
          <span>
            {summary.freePlaysCount} free {summary.freePlaysCount === 1 ? "play" : "plays"}
          </span>
        </div>
        <p className="relative mt-3 text-[11.5px] font-medium text-white/45">Net of voided rows</p>
      </article>

      {/* UPI */}
      <article className="card relative overflow-hidden p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">UPI collected</p>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-primary-pale text-ink-deep">
            <QrCode className="h-4 w-4" strokeWidth={2.3} />
          </span>
        </div>
        <p className="mt-4 font-display text-[28px] font-black leading-none tracking-[-0.035em] text-ink tabular-nums sm:text-[32px]">
          {formatINR(summary.upiRevenue)}
        </p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-paper" aria-hidden="true">
          <div className="flex h-full w-full">
            {summary.upiRevenue > 0 ? (
              <>
                <span className="h-full bg-ink" style={{ width: `${autoShareOfUpi}%` }} />
                <span className="h-full bg-info" style={{ width: `${manualShareOfUpi}%` }} />
              </>
            ) : null}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-medium text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-ink" /> Auto {formatINR(summary.upiAutoRevenue)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-info" /> Manual {formatINR(summary.upiManualRevenue)}
          </span>
        </div>
        <p className="mt-2 text-[11.5px] font-medium text-ink-faint">{upiShare}% of total revenue</p>
      </article>

      {/* Cash */}
      <article className="card relative overflow-hidden p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Cash collected</p>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-warning-soft text-warning-deep">
            <Banknote className="h-4 w-4" strokeWidth={2.3} />
          </span>
        </div>
        <p className="mt-4 font-display text-[28px] font-black leading-none tracking-[-0.035em] text-ink tabular-nums sm:text-[32px]">
          {formatINR(summary.cashRevenue)}
        </p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-paper" aria-hidden="true">
          <span className="block h-full rounded-full bg-warning-deep" style={{ width: `${cashShare}%` }} />
        </div>
        <p className="mt-2.5 text-[11.5px] font-medium text-ink-soft">
          <span className="font-bold text-ink">{cashShare}%</span> of revenue in the cash box
        </p>
        <p className="mt-2 text-[11.5px] font-medium text-ink-faint">Counted the moment you tap record</p>
      </article>

      {/* Payouts & net */}
      <article className="card relative overflow-hidden p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Payouts</p>
          <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-ink">
            <HandCoins className="h-4 w-4" strokeWidth={2.3} />
          </span>
        </div>
        <p className="mt-4 font-display text-[28px] font-black leading-none tracking-[-0.035em] text-ink tabular-nums sm:text-[32px]">
          <span className="mr-0.5 text-ink-faint">−</span>
          {formatINR(summary.totalPayouts)}
        </p>
        <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold ${
              netPositive ? "bg-primary-pale text-positive-deep" : "bg-negative-soft text-negative-deep"
            }`}
          >
            {netPositive ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            Net profit {formatINR(summary.netProfit)}
          </span>
        </div>
        <p className="mt-2.5 text-[11.5px] font-medium text-ink-soft">
          {summary.voidedCount > 0
            ? `${summary.voidedCount} voided ${summary.voidedCount === 1 ? "row" : "rows"} excluded from every total`
            : "Voided rows are always excluded from totals"}
        </p>
      </article>
    </section>
  );
});
