"use client";

import { memo, useState } from "react";
import Link from "next/link";
import { Ban, ChevronDown, Download, Loader2, ReceiptText, RefreshCw } from "lucide-react";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, cn, formatINR } from "@/lib/client-utils";
import type { GameDTO, TransactionDTO } from "@/lib/types";
import { LEDGER_FILTERS, modeMeta } from "./PaymentBits";

interface LedgerProps {
  transactions: TransactionDTO[];
  games: GameDTO[];
  filterMode: string;
  includeVoided: boolean;
  limit: number;
  refreshing: boolean;
  onFilterMode: (mode: string) => void;
  onIncludeVoided: (include: boolean) => void;
  onLoadMore: () => void;
  onRefresh: () => void;
  onVoid: (tx: TransactionDTO) => void;
  onChanged: () => void;
}

/** Inline game assignment for active auto-UPI credits that arrived Unassigned. */
function AssignGameSelect({ tx, games, onChanged }: { tx: TransactionDTO; games: GameDTO[]; onChanged: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const options = games.filter((game) => game.active && !game.isSquadBundle);
  if (options.length === 0) return null;

  async function assign(gameId: string) {
    setValue(gameId);
    if (!gameId) return;
    setBusy(true);
    try {
      const data = await apiFetch<{ ok: boolean; transaction: TransactionDTO }>(
        `/api/transactions/${encodeURIComponent(tx.txId)}/assign-game`,
        { method: "PATCH", body: JSON.stringify({ gameId }) },
      );
      toast.success(`Assigned to ${data.transaction.gameName} · game totals updated`);
      setValue("");
      onChanged();
    } catch (err) {
      setValue("");
      toast.error(err instanceof ApiError ? err.message : "Could not assign the game.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-berry">Needs a game</span>
      <div className="relative">
        <select
          aria-label={`Assign a game to ${tx.txId}`}
          value={value}
          disabled={busy}
          onChange={(event) => void assign(event.target.value)}
          className="min-h-10 appearance-none rounded-full border border-berry/30 bg-berry-soft py-2 pl-3.5 pr-8 text-[13px] font-bold text-berry outline-none transition focus:border-berry focus:ring-2 focus:ring-berry/25 disabled:opacity-60 sm:min-h-0 sm:py-1 sm:pl-3 sm:pr-7 sm:text-[12px]"
        >
          <option value="">Assign to…</option>
          {options.map((game) => (
            <option key={game.id} value={game.id}>
              {game.name}
            </option>
          ))}
        </select>
        {busy ? (
          <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-berry" />
        ) : (
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-berry" />
        )}
      </div>
    </div>
  );
}

interface LedgerRowProps {
  tx: TransactionDTO;
  games: GameDTO[];
  onVoid: (tx: TransactionDTO) => void;
  onChanged: () => void;
}

function sameLedgerRow(prev: LedgerRowProps, next: LedgerRowProps): boolean {
  if (prev.games !== next.games || prev.onVoid !== next.onVoid || prev.onChanged !== next.onChanged) return false;
  const a = prev.tx;
  const b = next.tx;
  return (
    a.txId === b.txId &&
    a.status === b.status &&
    a.type === b.type &&
    a.mode === b.mode &&
    a.amount === b.amount &&
    a.gameId === b.gameId &&
    a.gameName === b.gameName &&
    a.variantName === b.variantName &&
    a.payer === b.payer &&
    a.note === b.note &&
    a.utr === b.utr &&
    a.createdAt === b.createdAt &&
    a.voidReason === b.voidReason &&
    a.voidedAt === b.voidedAt
  );
}

/** One ledger row — memoized so a refresh only re-renders rows whose data actually changed. */
const LedgerRow = memo(function LedgerRow({ tx, games, onVoid, onChanged }: LedgerRowProps) {
  const voided = tx.status === "VOIDED";
  const meta = modeMeta(tx);
  const Icon = meta.Icon;
  const needsGame = !voided && tx.type === "SALE" && !tx.gameId;

  return (
    <li className={cn("cv-row px-4 py-3.5 transition hover:bg-surface-2/60 sm:px-5", voided && "bg-surface-2/50")}>
      <div className="flex items-start gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", meta.iconBox, voided && "opacity-60")}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("font-display text-[15px] font-bold leading-tight text-ink", voided && "text-ink-faint line-through")}>
              {tx.gameName}
            </span>
            {tx.variantName ? (
              <span
                className={cn(
                  "rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-semibold text-ink-soft ring-1 ring-line/70",
                  voided && "opacity-60",
                )}
              >
                {tx.variantName}
              </span>
            ) : null}
            {voided ? <span className="chip bg-coral-soft !px-2 !py-0.5 !text-[10px] text-negative-deep">Voided</span> : null}
          </div>

          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-ink-soft">
            <span className="font-semibold text-ink-soft">{tx.payer || "Walk-in"}</span>
            <span className="text-ink-faint">·</span>
            <RelativeTime iso={tx.createdAt} className="font-medium" />
            <span className="text-ink-faint">·</span>
            <span className="font-mono text-[10.5px] text-ink-faint">{tx.txId}</span>
          </p>

          {voided && tx.voidReason ? (
            <p className="mt-1 text-[12px] italic leading-relaxed text-negative-deep">Voided: {tx.voidReason}</p>
          ) : tx.note ? (
            <p className="mt-1 line-clamp-2 text-[12px] leading-relaxed text-ink-soft">{tx.note}</p>
          ) : null}

          {tx.utr ? (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-line/80 bg-surface-2 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-ink-soft">
              <span className="text-ink-faint">UTR</span> {tx.utr}
            </p>
          ) : null}

          {needsGame ? <AssignGameSelect tx={tx} games={games} onChanged={onChanged} /> : null}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
          <p
            className={cn(
              "font-display text-[17px] font-extrabold leading-none tabular-nums tracking-[-0.02em]",
              voided ? "text-ink-faint line-through" : "text-ink",
            )}
          >
            {meta.payout ? "−" : ""}
            {formatINR(tx.amount)}
          </p>
          <span className={cn("chip !px-2 !py-0.5 !text-[10px]", meta.badge, voided && "opacity-60")}>{meta.label}</span>
          {!voided ? (
            <button
              type="button"
              onClick={() => onVoid(tx)}
              aria-label={`Void ${tx.txId}`}
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-semibold text-ink-faint transition hover:bg-coral-soft hover:text-negative-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30 sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px]"
            >
              <Ban className="h-3.5 w-3.5 sm:h-3 sm:w-3" /> Void
            </button>
          ) : (
            <span className="text-[10.5px] font-medium text-ink-faint">kept for audit</span>
          )}
        </div>
      </div>
    </li>
  );
}, sameLedgerRow);

export const Ledger = memo(function Ledger({
  transactions,
  games,
  filterMode,
  includeVoided,
  limit,
  refreshing,
  onFilterMode,
  onIncludeVoided,
  onLoadMore,
  onRefresh,
  onVoid,
  onChanged,
}: LedgerProps) {
  return (
    <section className="card flex flex-col overflow-hidden" aria-label="Ledger">
      <div className="border-b border-line/80 px-4 pb-3.5 pt-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Ledger</h2>
            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11.5px] font-bold text-ink-soft">
              {transactions.length}
              {transactions.length >= limit ? "+" : ""}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh ledger"
              title="Refresh ledger"
              className="grid h-10 w-10 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:border-ink/25 hover:bg-surface-2 hover:text-ink disabled:opacity-60 sm:h-9 sm:w-9"
            >
              <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            </button>
            <a
              href="/api/export/csv?includeVoided=true"
              className="btn btn-secondary !px-3.5 !py-2.5 !text-[12.5px]"
              title="Download all rows (including voided) as CSV"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
              <span className="sm:hidden">CSV</span>
            </a>
          </div>
        </div>

        <div className="scroll-slim -mx-1 mt-3.5 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter ledger by payment mode">
          {LEDGER_FILTERS.map((filter) => {
            const active = filterMode === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                aria-pressed={active}
                onClick={() => onFilterMode(filter.value)}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-2 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 sm:py-1.5",
                  active
                    ? "border-ink bg-ink text-primary shadow-sm shadow-ink/15"
                    : "border-line bg-surface text-ink-soft hover:border-ink/25 hover:bg-surface-2 hover:text-ink",
                )}
              >
                {filter.label}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-3">
          <span className="text-[11.5px] font-medium text-ink-soft">Newest first · times in IST</span>
          <button
            type="button"
            role="switch"
            aria-checked={includeVoided}
            onClick={() => onIncludeVoided(!includeVoided)}
            className="inline-flex min-h-9 items-center gap-2 rounded-full px-2 py-1 text-[12px] font-semibold text-ink-soft transition hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25 sm:min-h-0 sm:px-1.5"
          >
            Show voided
            <span className={cn("relative h-5 w-9 rounded-full transition", includeVoided ? "bg-ink" : "bg-line")}>
              <span
                className={cn(
                  "absolute top-0.5 h-4 w-4 rounded-full shadow-sm transition-all",
                  includeVoided ? "left-[18px] bg-primary" : "left-0.5 bg-white",
                )}
              />
            </span>
          </button>
        </div>
      </div>

      {transactions.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-5 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-ink-faint">
            <ReceiptText className="h-6 w-6" />
          </span>
          <p className="mt-3 font-display text-base font-bold text-ink">
            {filterMode === "ALL" ? "No entries yet" : "Nothing matches this filter"}
          </p>
          <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-ink-soft">
            {filterMode === "ALL"
              ? "Record a cash or UPI Manual sale, or send a test alert from Webhooks to watch auto-UPI land here."
              : "Try another filter chip — or switch Show voided on to see cancelled rows."}
          </p>
          {filterMode !== "ALL" ? (
            <button type="button" onClick={() => onFilterMode("ALL")} className="btn btn-secondary mt-4 !py-2 !text-[12.5px]">
              Show all entries
            </button>
          ) : (
            <Link href="/webhooks" className="btn btn-secondary mt-4 !py-2 !text-[12.5px]">
              Open webhook simulator
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-line/70">
          {transactions.map((tx) => (
            <LedgerRow key={tx.txId} tx={tx} games={games} onVoid={onVoid} onChanged={onChanged} />
          ))}
        </ul>
      )}

      {transactions.length > 0 ? (
        <div className="flex flex-col items-center justify-between gap-2 border-t border-line/80 bg-surface-2/50 px-4 py-3 text-[11.5px] text-ink-soft sm:flex-row sm:px-5">
          <span>
            Showing {transactions.length} {transactions.length === 1 ? "row" : "rows"} · voided rows are never deleted
          </span>
          {transactions.length >= limit && limit < 500 ? (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={refreshing}
              className="btn btn-secondary !px-3.5 !py-2 !text-[12px]"
            >
              {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ChevronDown className="h-3.5 w-3.5" />}
              Show 100 more
            </button>
          ) : limit >= 500 ? (
            <span>Latest 500 shown — export CSV for the full ledger</span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
});
