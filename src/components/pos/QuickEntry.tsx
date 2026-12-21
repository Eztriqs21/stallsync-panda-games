"use client";

import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Gift,
  HandCoins,
  Hash,
  Info,
  Loader2,
  PencilLine,
  User,
} from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { ApiError, cn, formatINR, modeLabel, newRequestId } from "@/lib/client-utils";
import type { GameDTO, TransactionDTO } from "@/lib/types";
import { amountChipsFor, boundsFor, initialAmountFor, selectableVariantsOf } from "./helpers";
import { ModeToggle, type PaymentMode } from "./PaymentBits";
import type { SubmitEntry } from "./types";

interface QuickEntryProps {
  games: GameDTO[];
  submitEntry: SubmitEntry;
  onOpenPayout: () => void;
  onOpenFree: () => void;
}

export const QuickEntry = memo(function QuickEntry({ games, submitEntry, onOpenPayout, onOpenFree }: QuickEntryProps) {
  const toast = useToast();
  const singleGames = useMemo(() => games.filter((game) => game.active && !game.isSquadBundle), [games]);

  const initial = useMemo(() => {
    const game = singleGames[0] ?? null;
    const variant = selectableVariantsOf(game)[0] ?? null;
    return {
      gameId: game?.id ?? null,
      variantId: variant?.id ?? null,
      amount: String(initialAmountFor(game, variant)),
    };
    // Only used to seed first render; later selection changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [selectedGameId, setSelectedGameId] = useState<string | null>(initial.gameId);
  const [variantId, setVariantId] = useState<string | null>(initial.variantId);
  const [mode, setMode] = useState<PaymentMode>("CASH");
  const [amountStr, setAmountStr] = useState(initial.amount);
  const [payer, setPayer] = useState("");
  const [note, setNote] = useState("");
  const [utr, setUtr] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const reqIdRef = useRef(newRequestId("sale"));

  const selectedGame = useMemo(
    () => singleGames.find((game) => game.id === selectedGameId) ?? singleGames[0] ?? null,
    [singleGames, selectedGameId],
  );
  const variants = useMemo(() => selectableVariantsOf(selectedGame), [selectedGame]);
  const selectedVariant = useMemo(
    () => variants.find((variant) => variant.id === variantId) ?? variants[0] ?? null,
    [variants, variantId],
  );

  // Whenever the effective game / option changes (selection, fallback after a
  // config edit, or variant rows refreshing), reset the stake to a sensible default.
  const selectionKey = `${selectedGame?.id ?? ""}:${selectedVariant?.id ?? ""}`;
  const prevSelectionRef = useRef(selectionKey);
  useEffect(() => {
    if (prevSelectionRef.current === selectionKey) return;
    prevSelectionRef.current = selectionKey;
    setAmountStr(String(initialAmountFor(selectedGame, selectedVariant)));
    setError(null);
  }, [selectionKey, selectedGame, selectedVariant]);

  const bounds = selectedGame ? boundsFor(selectedGame, selectedVariant) : null;
  const chips = bounds ? amountChipsFor(bounds) : [];
  const parsedAmount = Number(amountStr);
  const amountIsValid = Number.isFinite(parsedAmount) && parsedAmount > 0;
  const optionStep = variants.length > 0 ? 3 : 2;
  const paymentStep = optionStep;
  const amountStep = optionStep + 1;
  const detailsStep = optionStep + 2;

  function handleGameSelect(game: GameDTO) {
    if (submitting) return;
    setSelectedGameId(game.id);
    setVariantId(selectableVariantsOf(game)[0]?.id ?? null);
    setError(null);
  }

  function handleVariantSelect(nextVariantId: string) {
    if (submitting) return;
    setVariantId(nextVariantId);
    setError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || !selectedGame || !bounds) return;
    setError(null);

    const amount = Number(amountStr);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter a valid sale amount greater than zero.");
      return;
    }
    if (amount < bounds.min || amount > bounds.max) {
      const label = selectedVariant ? `"${selectedVariant.name}"` : `"${selectedGame.name}"`;
      setError(
        bounds.min === bounds.max
          ? `${label} has a fixed stake of ${formatINR(bounds.min)}.`
          : `${label} accepts ${formatINR(bounds.min)}–${formatINR(bounds.max)}.`,
      );
      return;
    }
    const cleanUtr = utr.trim();
    if (mode === "UPI_MANUAL" && cleanUtr && !/^[A-Za-z0-9]{4,40}$/.test(cleanUtr)) {
      setError("UTR must be 4–40 letters or numbers (leading zeros are kept).");
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await submitEntry({
        endpoint: "/api/transactions",
        label: `${formatINR(amount)} ${mode === "CASH" ? "Cash" : "UPI Manual"} · ${selectedGame.name}`,
        body: {
          clientRequestId: reqIdRef.current,
          clientCreatedAt: new Date().toISOString(),
          gameId: selectedGame.id,
          ...(selectedVariant ? { variantId: selectedVariant.id } : {}),
          mode,
          amount,
          ...(payer.trim() ? { payer: payer.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(mode === "UPI_MANUAL" && cleanUtr ? { utr: cleanUtr } : {}),
        },
      });
      reqIdRef.current = newRequestId("sale");
      if (outcome.queued) {
        toast.info(`${formatINR(amount)} ${modeLabel(mode)} sale saved offline — it will sync automatically.`);
      } else {
        const tx = outcome.data.transaction as TransactionDTO | undefined;
        const idempotent = outcome.data.idempotent === true;
        toast.success(
          `${idempotent ? "Sale already recorded" : "Recorded"}: ${formatINR(tx?.amount ?? amount)} ${modeLabel(tx?.mode ?? mode)} · ${tx?.gameName ?? selectedGame.name}${
            tx?.variantName ? ` · ${tx.variantName}` : ""
          }`,
        );
      }
      setPayer("");
      setNote("");
      setUtr("");
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the sale. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="card overflow-hidden" aria-label="Register a sale">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 bg-surface-2/70 px-4 py-4 sm:px-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">New entry</p>
          <h2 className="font-display text-[22px] font-extrabold tracking-[-0.025em] text-ink">Register a sale</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenFree}
            className="inline-flex items-center gap-1.5 rounded-full border border-berry/25 bg-berry-soft px-3 py-2 text-[12px] font-bold text-berry transition hover:border-berry/60 hover:bg-berry-soft/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-berry/30"
          >
            <Gift className="h-3.5 w-3.5" /> 4+1 Free
          </button>
          <button
            type="button"
            onClick={onOpenPayout}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-2 text-[12px] font-bold text-ink-soft transition hover:border-ink/25 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
          >
            <HandCoins className="h-3.5 w-3.5" /> Payout
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5 px-4 py-5 sm:px-5" noValidate>
        {/* Game */}
        <div>
          <span className="field-label">1 · Choose a game</span>
          {singleGames.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-surface-2/60 p-4 text-center">
              <p className="text-sm font-semibold text-ink">No active single-player games yet.</p>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
                Add or enable a game in Games &amp; Setup and it will show up here right away.
              </p>
              <Link href="/setup" className="btn btn-secondary mt-3 !rounded-full !py-2 !text-[13px]">
                Open Games &amp; Setup
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              {singleGames.map((game) => {
                const active = selectedGame?.id === game.id;
                return (
                  <button
                    key={game.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleGameSelect(game)}
                    className={cn(
                      "relative rounded-2xl border p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/35",
                      active
                        ? "border-ink bg-primary text-ink shadow-sm shadow-ink/15"
                        : "border-line bg-surface hover:border-ink/25 hover:bg-surface-2",
                    )}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate font-display text-[15px] font-bold text-ink">{game.name}</span>
                        <span className={cn("mt-0.5 block text-[11.5px] font-medium", active ? "text-ink/70" : "text-ink-soft")}>
                          {game.minAmount === game.maxAmount
                            ? formatINR(game.minAmount)
                            : `${formatINR(game.minAmount)}–${formatINR(game.maxAmount)}`}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "grid h-5 w-5 shrink-0 place-items-center rounded-full border transition",
                          active ? "border-ink bg-ink text-primary" : "border-ink/20 bg-surface text-transparent",
                        )}
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    </span>
                    {game.description ? (
                      <span className={cn("mt-1.5 line-clamp-2 block text-[11.5px] leading-snug", active ? "text-ink/70" : "text-ink-soft")}>
                        {game.description}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
          {selectedGame?.rulesText ? (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-[11.5px] leading-relaxed text-ink-soft">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-deep" />
              <span>
                <span className="font-semibold text-ink">Win rules:</span> {selectedGame.rulesText}
              </span>
            </p>
          ) : null}
        </div>

        {/* Variants / options */}
        {variants.length > 0 ? (
          <div>
            <span className="field-label">2 · Pick the call</span>
            <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Game option">
              {variants.map((variant) => {
                const active = selectedVariant?.id === variant.id;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleVariantSelect(variant.id)}
                    className={cn(
                      "rounded-2xl border px-3.5 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/35",
                      active
                        ? "border-ink bg-ink text-primary shadow-sm shadow-ink/20"
                        : "border-line bg-surface text-ink hover:border-ink/25 hover:bg-surface-2",
                    )}
                  >
                    <span className="block text-[13px] font-bold leading-tight">{variant.name}</span>
                    <span className={cn("mt-0.5 block text-[11.5px] font-medium", active ? "text-primary/70" : "text-ink-soft")}>
                      {variant.payoutNote || `${variant.multiplier}× payout`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Payment mode */}
        <div>
          <span className="field-label">{paymentStep} · Payment mode</span>
          <ModeToggle
            value={mode}
            onChange={(next) => {
              setMode(next);
              setError(null);
            }}
            disabled={submitting}
          />
          <p className="mt-2 text-[11.5px] leading-relaxed text-ink-soft">
            {mode === "CASH"
              ? "Cash handed over at the stall — recorded instantly in the drawer total."
              : "UPI paid straight to the stall's QR or number and checked on your phone."}
          </p>
        </div>

        {/* Amount */}
        <div>
          <span className="field-label">{amountStep} · Amount</span>
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => {
              const active = amountIsValid && Math.round(parsedAmount * 100) === chip * 100;
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setAmountStr(String(chip));
                    setError(null);
                  }}
                  className={cn(
                    "min-w-[64px] rounded-full border px-3.5 py-2.5 font-display text-[15px] font-bold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/35",
                    active
                      ? "border-ink bg-primary text-ink shadow-sm"
                      : "border-line bg-surface text-ink hover:border-ink/25 hover:bg-surface-2",
                  )}
                >
                  {formatINR(chip)}
                </button>
              );
            })}
            {bounds && bounds.min !== bounds.max ? (
              <label className="relative flex min-w-[118px] flex-1 items-center sm:max-w-[156px]">
                <span className="pointer-events-none absolute left-3 text-sm font-semibold text-ink-faint">₹</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={bounds.min}
                  max={bounds.max}
                  step="1"
                  value={amountStr}
                  onChange={(event) => {
                    setAmountStr(event.target.value);
                    setError(null);
                  }}
                  aria-label="Custom amount"
                  className="w-full rounded-xl border border-ink/25 bg-surface py-2.5 pl-7 pr-3 font-display text-[15px] font-bold tabular-nums text-ink outline-none transition placeholder:text-ink-faint focus:border-ink focus:ring-4 focus:ring-primary/35"
                />
              </label>
            ) : null}
          </div>
          {bounds ? (
            <p className="mt-1.5 text-[11.5px] text-ink-soft">
              {bounds.min === bounds.max
                ? `Fixed stake ${formatINR(bounds.min)} for this option.`
                : `Allowed range ${formatINR(bounds.min)}–${formatINR(bounds.max)} · custom amounts welcome.`}
            </p>
          ) : null}
        </div>

        {/* Optional details */}
        <div>
          <span className="field-label">
            {detailsStep} · Details{" "}
            <span className="font-medium normal-case tracking-normal text-ink-faint">(optional)</span>
          </span>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                type="text"
                value={payer}
                onChange={(event) => setPayer(event.target.value)}
                maxLength={80}
                placeholder="Payer name (e.g. Aarav)"
                aria-label="Payer name"
                className="input !py-2.5 !pl-9 !text-[16px] sm:!text-[14px]"
              />
            </div>
            <div className="relative">
              <PencilLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
              <input
                type="text"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={240}
                placeholder="Note (e.g. 3 darts · Level 2)"
                aria-label="Note"
                className="input !py-2.5 !pl-9 !text-[16px] sm:!text-[14px]"
              />
            </div>
            {mode === "UPI_MANUAL" ? (
              <div className="relative sm:col-span-2">
                <Hash className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                <input
                  type="text"
                  value={utr}
                  onChange={(event) => setUtr(event.target.value.replace(/\s+/g, ""))}
                  maxLength={40}
                  placeholder="UTR / Ref no. from the UPI app (optional — blocks duplicate UTRs)"
                  aria-label="UTR or UPI reference number"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className="input !py-2.5 !pl-9 font-mono !text-[16px] sm:!text-[13px]"
                />
              </div>
            ) : null}
          </div>
        </div>

        {error ? (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-coral/20 bg-coral-soft px-3 py-2.5 text-[13px] font-medium text-negative-deep">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !selectedGame}
          className="btn btn-primary w-full !py-4 !text-[15px]"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-ink" />}
          {selectedGame
            ? `Record ${amountIsValid ? formatINR(parsedAmount) : "sale"} ${mode === "CASH" ? "Cash" : "UPI Manual"} sale`
            : "Add a game to start selling"}
          {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
        </button>
      </form>
    </section>
  );
});
