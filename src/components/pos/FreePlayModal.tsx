"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, Check, Gift, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ApiError, cn, formatINR, newRequestId } from "@/lib/client-utils";
import type { GameDTO, TransactionDTO } from "@/lib/types";
import { freeEligibleGames } from "./helpers";
import type { SubmitEntry } from "./types";

interface FreePlayModalProps {
  open: boolean;
  onClose: () => void;
  games: GameDTO[];
  submitEntry: SubmitEntry;
}

/**
 * 4+1 loyalty free play. Logged as a FREE_COUPON row: ₹0 revenue, +1 free play,
 * valid only on games priced from ₹50 (never the Squad bundle).
 */
export function FreePlayModal({ open, onClose, games, submitEntry }: FreePlayModalProps) {
  const toast = useToast();
  const [gameId, setGameId] = useState<string | null>(null);
  const [payer, setPayer] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reqIdRef = useRef(newRequestId("free"));

  const eligible = useMemo(() => freeEligibleGames(games), [games]);
  const selectedGame = eligible.find((game) => game.id === gameId) ?? eligible[0] ?? null;

  useEffect(() => {
    if (!open) return;
    setPayer("");
    setNote("");
    setError(null);
    setBusy(false);
    const list = freeEligibleGames(games);
    setGameId(list[0]?.id ?? null);
    reqIdRef.current = newRequestId("free");
    // Reset the form each time the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !selectedGame) return;
    setBusy(true);
    setError(null);
    try {
      const outcome = await submitEntry({
        endpoint: "/api/transactions",
        label: `4+1 free play · ${selectedGame.name}`,
        body: {
          clientRequestId: reqIdRef.current,
          clientCreatedAt: new Date().toISOString(),
          isFree: true,
          gameId: selectedGame.id,
          ...(payer.trim() ? { payer: payer.trim() } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      reqIdRef.current = newRequestId("free");
      if (outcome.queued) {
        toast.info("4+1 free play saved offline — it will sync automatically.");
      } else {
        const tx = outcome.data.transaction as TransactionDTO | undefined;
        toast.success(`4+1 free play logged · ${tx?.gameName ?? selectedGame.name} · ₹0 revenue, 1 free play added`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not log the free play. Please try again.");
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="4+1 Free Play"
      subtitle="Reward the fifth visit — a free play without inflating revenue."
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-secondary flex-1 sm:flex-none">
            Cancel
          </button>
          <button type="submit" form="free-play-form" disabled={busy || !selectedGame} className="btn btn-primary flex-1 sm:flex-none">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4 text-ink" />}
            {busy ? "Logging…" : "Log free play (₹0)"}
          </button>
        </>
      }
    >
      <form id="free-play-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="flex items-start gap-2.5 rounded-2xl border border-berry/20 bg-berry-soft px-3.5 py-3 text-[12.5px] leading-relaxed text-berry">
          <Gift className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            For any <span className="font-bold">₹50 single game</span>. Saved as a free coupon: ₹0 revenue, +1 to free plays, never
            valid on the Squad bundle.
          </p>
        </div>

        <div>
          <span className="field-label">Game</span>
          {eligible.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line bg-surface-2/70 px-3.5 py-3 text-[13px] text-ink-soft">
              No eligible game found. Enable or add a single-player game starting at ₹50 in Games &amp; Setup.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Free play game">
              {eligible.map((game) => {
                const active = selectedGame?.id === game.id;
                return (
                  <button
                    key={game.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setGameId(game.id);
                      setError(null);
                    }}
                    className={cn(
                      "rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-berry/35",
                      active
                        ? "border-berry/50 bg-berry-soft text-ink shadow-sm ring-1 ring-berry/30"
                        : "border-line bg-surface text-ink hover:border-ink/25 hover:bg-surface-2",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-display text-[15px] font-bold">{game.name}</span>
                      {active ? <Check className="h-4 w-4 text-berry" strokeWidth={3} /> : null}
                    </span>
                    <span className={cn("mt-0.5 block text-[11.5px] font-medium", active ? "text-berry" : "text-ink-soft")}>
                      {formatINR(game.minAmount)}–{formatINR(game.maxAmount)} · ₹0 today
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="free-payer">
              Payer / member
            </label>
            <input
              id="free-payer"
              type="text"
              maxLength={80}
              value={payer}
              onChange={(event) => setPayer(event.target.value)}
              placeholder="e.g. Sara (5th visit)"
              className="input"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="free-note">
              Note <span className="font-medium normal-case tracking-normal text-ink-faint">(optional)</span>
            </label>
            <input
              id="free-note"
              type="text"
              maxLength={240}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="4+1 loyalty card"
              className="input"
            />
          </div>
        </div>

        <p className="text-[12px] leading-relaxed text-ink-soft">
          The ledger stores this with a default note of <span className="font-medium text-ink">“4+1 Free Play (capped at ₹50 game)”</span>{" "}
          when you leave the note blank.
        </p>

        {error ? (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-coral/20 bg-coral-soft px-3 py-2.5 text-[13px] font-medium text-negative-deep">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
