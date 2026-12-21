"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Calculator, Check, HandCoins, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ApiError, cn, formatINR, newRequestId } from "@/lib/client-utils";
import type { GameDTO, TransactionDTO, VariantDTO } from "@/lib/types";
import { ModeToggle, type PaymentMode } from "./PaymentBits";
import type { SubmitEntry } from "./types";

interface PayoutModalProps {
  open: boolean;
  onClose: () => void;
  games: GameDTO[];
  submitEntry: SubmitEntry;
}

function roundRupeesToPaise(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Stake the calculator starts from: squad total, fixed option stake, or default game stake. */
function baseStakeFor(game: GameDTO, variant: VariantDTO | null): string {
  if (game.isSquadBundle) return String(game.defaultAmount * game.bundleCount);
  if (variant?.fixedAmount) return String(variant.fixedAmount);
  return String(game.defaultAmount);
}

/** Suggested payout = stake × multiplier. Uses integer paise to avoid float drift. */
function suggestionFor(game: GameDTO, variant: VariantDTO | null, stake: number): number | null {
  if (!variant) return null;
  let base = stake;
  if (game.isSquadBundle) base = game.defaultAmount * game.bundleCount;
  else if (variant.fixedAmount) base = variant.fixedAmount;
  if (!Number.isFinite(base) || base <= 0) return null;
  const paise = Math.round(base * 100);
  return roundRupeesToPaise(Math.round(paise * variant.multiplier) / 100);
}

/**
 * Winner payout entry with a built-in multiplier calculator. Payouts are
 * recorded as PAYOUT rows — never revenue — and reduce net profit.
 */
export function PayoutModal({ open, onClose, games, submitEntry }: PayoutModalProps) {
  const toast = useToast();
  const [gameId, setGameId] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string>("none");
  const [stakeStr, setStakeStr] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [autoAmount, setAutoAmount] = useState(true);
  const [mode, setMode] = useState<PaymentMode>("CASH");
  const [payer, setPayer] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reqIdRef = useRef(newRequestId("payout"));

  const activeGames = useMemo(() => games.filter((game) => game.active), [games]);
  const selectedGame = activeGames.find((game) => game.id === gameId) ?? activeGames[0] ?? null;
  const payVariants = selectedGame?.variants ?? [];
  const selectedVariant = payVariants.find((variant) => variant.id === variantId) ?? null;

  const stakeNum = Number(stakeStr);
  const suggested = selectedGame && selectedVariant ? suggestionFor(selectedGame, selectedVariant, stakeNum) : null;
  const amountNum = Number(amountStr);
  const stakeLocked = Boolean(selectedGame && (selectedGame.isSquadBundle || selectedVariant?.fixedAmount));
  const differsFromSuggestion = suggested !== null && Math.round(amountNum * 100) !== Math.round(suggested * 100);

  useEffect(() => {
    if (!open) return;
    const list = games.filter((game) => game.active);
    const preferred = list.find((game) => !game.isSquadBundle) ?? list[0] ?? null;
    const variant = preferred?.variants[0] ?? null;
    setGameId(preferred?.id ?? null);
    setVariantId(variant?.id ?? "none");
    if (preferred) {
      const stake = baseStakeFor(preferred, variant);
      const suggestion = suggestionFor(preferred, variant, Number(stake));
      setStakeStr(stake);
      setAmountStr(suggestion !== null ? String(suggestion) : "");
    } else {
      setStakeStr("");
      setAmountStr("");
    }
    setAutoAmount(true);
    setMode("CASH");
    setPayer("");
    setNote("");
    setError(null);
    setBusy(false);
    reqIdRef.current = newRequestId("payout");
    // Reset the form each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function applySuggestionFor(game: GameDTO, variant: VariantDTO | null) {
    const stake = baseStakeFor(game, variant);
    setStakeStr(stake);
    const suggestion = suggestionFor(game, variant, Number(stake));
    if (suggestion !== null) {
      setAmountStr(String(suggestion));
      setAutoAmount(true);
    }
  }

  function handleGameChange(nextGameId: string) {
    const game = activeGames.find((item) => item.id === nextGameId) ?? null;
    setGameId(nextGameId);
    setError(null);
    if (!game) return;
    const variant = game.variants[0] ?? null;
    setVariantId(variant?.id ?? "none");
    applySuggestionFor(game, variant);
  }

  function handleVariantChange(nextVariantId: string) {
    setVariantId(nextVariantId);
    setError(null);
    if (!selectedGame) return;
    const variant = payVariants.find((item) => item.id === nextVariantId) ?? null;
    if (variant) applySuggestionFor(selectedGame, variant);
  }

  function handleStakeChange(next: string) {
    setStakeStr(next);
    if (selectedGame && selectedVariant && autoAmount) {
      const suggestion = suggestionFor(selectedGame, selectedVariant, Number(next));
      if (suggestion !== null) setAmountStr(String(suggestion));
      else if (!next.trim()) setAmountStr("");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !selectedGame) return;
    setError(null);
    const amount = Number(amountStr);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a payout amount greater than zero.");
      return;
    }
    if (amount > 50000) {
      setError("Payout amount cannot exceed ₹50,000.");
      return;
    }
    if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
      setError("Payout amount can have at most two decimal places.");
      return;
    }
    setBusy(true);
    try {
      const outcome = await submitEntry({
        endpoint: "/api/payouts",
        label: `Payout ${formatINR(amount)} · ${selectedGame.name}`,
        body: {
          clientRequestId: reqIdRef.current,
          clientCreatedAt: new Date().toISOString(),
          gameId: selectedGame.id,
          ...(selectedVariant ? { variantId: selectedVariant.id } : {}),
          mode,
          amount,
          ...(payer.trim() ? { payer: payer.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      reqIdRef.current = newRequestId("payout");
      if (outcome.queued) {
        toast.info(`Payout of ${formatINR(amount)} saved offline — it will sync automatically.`);
      } else {
        const tx = outcome.data.transaction as TransactionDTO | undefined;
        toast.success(
          `Payout recorded: ${formatINR(tx?.amount ?? amount)} · ${tx?.gameName ?? selectedGame.name}${payer.trim() ? ` · ${payer.trim()}` : ""}`,
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the payout. Please try again.");
      setBusy(false);
    }
  }

  const multiplierHint = selectedVariant ? `${selectedVariant.multiplier}×` : null;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Log a winner payout"
      subtitle="Counted in payouts and deducted from net profit — never treated as revenue."
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-secondary flex-1 sm:flex-none">
            Cancel
          </button>
          <button type="submit" form="payout-form" disabled={busy || !selectedGame} className="btn flex-1 bg-ink text-primary hover:bg-ink/85 sm:flex-none">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <HandCoins className="h-4 w-4" />}
            {busy ? "Recording…" : `Record payout${amountNum > 0 && Number.isFinite(amountNum) ? ` ${formatINR(amountNum)}` : ""}`}
          </button>
        </>
      }
    >
      <form id="payout-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="payout-game">
              Game
            </label>
            <select
              id="payout-game"
              value={selectedGame?.id ?? ""}
              onChange={(event) => handleGameChange(event.target.value)}
              disabled={busy || activeGames.length === 0}
              className="input !py-2.5"
            >
              {activeGames.length === 0 ? <option value="">No active games</option> : null}
              {activeGames.map((game) => (
                <option key={game.id} value={game.id}>
                  {game.name}
                  {game.isSquadBundle ? ` (×${game.bundleCount} bundle)` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="payout-variant">
              Win option
            </label>
            <select
              id="payout-variant"
              value={selectedVariant?.id ?? "none"}
              onChange={(event) => handleVariantChange(event.target.value)}
              disabled={busy || !selectedGame}
              className="input !py-2.5"
            >
              <option value="none">No specific option</option>
              {payVariants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Calculator */}
        {selectedVariant ? (
          <div className="rounded-2xl border border-primary/60 bg-primary-pale/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-deep">
                <Calculator className="h-3.5 w-3.5" /> Payout calculator
              </p>
              <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[11px] font-bold text-primary">{multiplierHint}</span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="font-display text-[26px] font-extrabold leading-none tracking-[-0.03em] text-ink tabular-nums">
                  {suggested !== null ? formatINR(suggested) : "—"}
                </p>
                <p className="mt-1 text-[11.5px] font-medium text-ink-soft">
                  {selectedGame?.isSquadBundle
                    ? `${formatINR((selectedGame?.defaultAmount ?? 0) * (selectedGame?.bundleCount ?? 1))} squad stake × ${selectedVariant.multiplier}`
                    : selectedVariant.fixedAmount
                      ? `Fixed ${formatINR(selectedVariant.fixedAmount)} stake × ${selectedVariant.multiplier}`
                      : `${formatINR(Number.isFinite(stakeNum) && stakeNum > 0 ? stakeNum : 0)} stake × ${selectedVariant.multiplier}`}
                  {selectedVariant.payoutNote ? ` · ${selectedVariant.payoutNote}` : ""}
                </p>
              </div>
              {differsFromSuggestion && suggested !== null ? (
                <button
                  type="button"
                  onClick={() => {
                    setAmountStr(String(suggested));
                    setAutoAmount(true);
                  }}
                  className="btn btn-secondary !px-3.5 !py-2 !text-[12px]"
                >
                  <Check className="h-3.5 w-3.5 text-ink-deep" /> Use {formatINR(suggested)}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-soft">
            Pick a win option to auto-calculate the payout from the stake × multiplier. You can still record any custom payout amount
            below.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="payout-stake">
              {selectedGame?.isSquadBundle ? "Squad stake (₹)" : "Winner's stake (₹)"}
            </label>
            <input
              id="payout-stake"
              type="number"
              inputMode="decimal"
              min={1}
              step="1"
              value={stakeStr}
              onChange={(event) => handleStakeChange(event.target.value)}
              disabled={busy || stakeLocked || !selectedGame}
              placeholder="e.g. 100"
              className="input !py-2.5 tabular-nums"
            />
            <p className="mt-1 text-[11px] text-ink-soft">
              {selectedGame?.isSquadBundle
                ? `${selectedGame.bundleCount} friends × ${formatINR(selectedGame.defaultAmount)}`
                : stakeLocked
                  ? "Fixed by the selected option"
                  : "What the winner paid to play"}
            </p>
          </div>
          <div>
            <label className="field-label" htmlFor="payout-amount">
              Payout amount (₹)
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-ink-faint">₹</span>
              <input
                id="payout-amount"
                type="number"
                inputMode="decimal"
                min={1}
                max={50000}
                step="0.01"
                value={amountStr}
                onChange={(event) => {
                  setAmountStr(event.target.value);
                  setAutoAmount(false);
                  setError(null);
                }}
                disabled={busy || !selectedGame}
                placeholder="0"
                className="input !py-2.5 !pl-7 font-display !font-bold tabular-nums"
              />
            </div>
            <p className="mt-1 text-[11px] text-ink-soft">
              {autoAmount ? "Auto-filled from the calculator — edit to override" : "Custom amount — tap Use to return to the suggestion"}
            </p>
          </div>
        </div>

        <div>
          <span className="field-label">Paid out via</span>
          <ModeToggle
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            disabled={busy}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="payout-payer">
              Winner <span className="font-medium normal-case tracking-normal text-ink-faint">(optional)</span>
            </label>
            <input
              id="payout-payer"
              type="text"
              maxLength={80}
              value={payer}
              onChange={(event) => setPayer(event.target.value)}
              placeholder="e.g. Aarav"
              className="input !py-2.5"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="payout-note">
              Note <span className="font-medium normal-case tracking-normal text-ink-faint">(optional)</span>
            </label>
            <input
              id="payout-note"
              type="text"
              maxLength={240}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. ₹100 stake · Level 1"
              className="input !py-2.5"
            />
          </div>
        </div>

        {error ? (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-coral/20 bg-coral-soft px-3 py-2.5 text-[13px] font-medium text-negative-deep">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        {selectedGame && (selectedGame.rulesText || payVariants.length > 0) ? (
          <div className={cn("rounded-2xl bg-surface-2 px-3.5 py-3 text-[11.5px] leading-relaxed text-ink-soft")}>
            {selectedGame.rulesText ? (
              <p>
                <span className="font-semibold text-ink">Rules:</span> {selectedGame.rulesText}
              </p>
            ) : null}
            {payVariants.length > 0 ? (
              <p className={cn(selectedGame.rulesText && "mt-1.5")}>
                {payVariants.map((variant) => `${variant.name}: ${variant.payoutNote || `${variant.multiplier}×`}`).join(" · ")}
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
