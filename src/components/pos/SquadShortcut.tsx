"use client";

import { memo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Users } from "lucide-react";
import { useToast } from "@/components/ui/Toast";
import { ApiError, formatINR, modeLabel, newRequestId } from "@/lib/client-utils";
import type { GameDTO, TransactionDTO } from "@/lib/types";
import { ModeToggle, type PaymentMode } from "./PaymentBits";
import type { SubmitEntry } from "./types";

/**
 * Squad ×N shortcut: one tap creates N separate paid sales (each at the
 * per-friend price) through the atomic bundle endpoint.
 */
export const SquadShortcut = memo(function SquadShortcut({ games, submitEntry }: { games: GameDTO[]; submitEntry: SubmitEntry }) {
  const toast = useToast();
  const [mode, setMode] = useState<PaymentMode>("CASH");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(newRequestId("squad"));

  const squad = games.find((game) => game.active && game.isSquadBundle) ?? null;
  if (!squad) return null;

  const perFriend = squad.defaultAmount;
  const count = squad.bundleCount;
  const total = perFriend * count;

  async function handleSquad() {
    if (busy || !squad) return;
    setBusy(true);
    setError(null);
    const endpointGame = squad;
    try {
      const outcome = await submitEntry({
        endpoint: "/api/transactions/bundle",
        label: `Squad ×${count} · ${formatINR(total)} ${mode === "CASH" ? "Cash" : "UPI Manual"}`,
        body: {
          clientRequestId: reqIdRef.current,
          clientCreatedAt: new Date().toISOString(),
          gameId: endpointGame.id,
          mode,
          ...(payer.trim() ? { payer: payer.trim() } : {}),
        },
      });
      reqIdRef.current = newRequestId("squad");
      if (outcome.queued) {
        toast.info(`Squad ×${count} (${formatINR(total)}) saved offline — it will sync automatically.`);
      } else {
        const txs = (outcome.data.transactions as TransactionDTO[] | undefined) ?? [];
        const totalRecorded = typeof outcome.data.total === "number" ? outcome.data.total : total;
        const rowCount = txs.length || count;
        toast.success(
          `${rowCount} separate ${formatINR(perFriend)} ${modeLabel(mode)} sales logged · ${formatINR(totalRecorded)} total`,
        );
      }
      setPayer("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not log the squad bundle. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card relative overflow-hidden p-4 sm:p-5" aria-label="Squad bundle shortcut">
      <div className="pointer-events-none absolute -right-12 -top-14 h-40 w-40 bg-[radial-gradient(closest-side,rgba(159,232,112,0.2),transparent)]" />
      <div className="relative flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-ink shadow-sm shadow-ink/10">
          <Users className="h-5 w-5" strokeWidth={2.3} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lg font-extrabold tracking-[-0.02em] text-ink">Squad ×{count}</h3>
            <span className="chip bg-berry-soft text-berry">Bundle shortcut</span>
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
            {formatINR(perFriend)} × {count} friends = <span className="font-bold text-ink">{formatINR(total)}</span>. One tap logs{" "}
            {count} separate paid sales at {formatINR(perFriend)} each.
          </p>
          {squad.rulesText ? <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">{squad.rulesText}</p> : null}
        </div>
      </div>

      <div className="relative mt-4 grid gap-2.5 sm:grid-cols-2">
        <ModeToggle
          value={mode}
          onChange={(next) => {
            setMode(next);
            setError(null);
          }}
          disabled={busy}
          compact
        />
        <input
          type="text"
          value={payer}
          onChange={(event) => setPayer(event.target.value)}
          maxLength={80}
          placeholder="Team / payer name (optional)"
          aria-label="Squad payer name"
          className="input !py-2.5 !text-[16px] sm:!text-[13.5px]"
        />
      </div>

      {error ? (
        <div role="alert" className="relative mt-3 flex items-start gap-2 rounded-xl border border-coral/20 bg-coral-soft px-3 py-2.5 text-[13px] font-medium text-negative-deep">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <button type="button" onClick={handleSquad} disabled={busy} className="btn btn-primary relative mt-3 w-full !py-3.5 !text-[14.5px]">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-ink" />}
        Log Squad ×{count} · {formatINR(total)} {mode === "CASH" ? "Cash" : "UPI Manual"}
      </button>
    </section>
  );
});
