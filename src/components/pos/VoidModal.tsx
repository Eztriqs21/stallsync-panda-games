"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Ban, Info, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, cn, formatINR, isNetworkError } from "@/lib/client-utils";
import type { TransactionDTO } from "@/lib/types";
import { modeMeta } from "./PaymentBits";

interface VoidModalProps {
  tx: TransactionDTO | null;
  onClose: () => void;
  onVoided: () => void;
}

const REASON_CHIPS = ["Duplicate entry", "Wrong amount keyed", "Customer cancelled", "Test / training entry"];

/** Soft-void only: the row stays in the ledger, marked VOIDED with a reason and timestamp. */
export function VoidModal({ tx, onClose, onVoided }: VoidModalProps) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!tx) return;
    setReason("");
    setError(null);
    setBusy(false);
  }, [tx]);

  if (!tx) return null;

  const meta = modeMeta(tx);
  const Icon = meta.Icon;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !tx) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/transactions/${encodeURIComponent(tx.txId)}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() || "No reason provided" }),
      });
      toast.success("Transaction voided — excluded from totals and kept in the ledger for audit.");
      onVoided();
      onClose();
    } catch (err) {
      if (isNetworkError(err)) {
        setError("Voiding needs a live connection so the audit log stays accurate. Try again once you're back online.");
      } else {
        setError(err instanceof ApiError ? err.message : "Could not void the transaction. Please try again.");
      }
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(tx)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Void this transaction?"
      subtitle="Soft void — nothing is ever deleted from the ledger."
      tone="danger"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="btn btn-secondary flex-1 sm:flex-none">
            Keep transaction
          </button>
          <button type="submit" form="void-form" disabled={busy} className="btn btn-danger flex-1 sm:flex-none">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
            {busy ? "Voiding…" : "Void transaction"}
          </button>
        </>
      }
    >
      <form id="void-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3.5">
          <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-2xl", meta.iconBox)}>
            <Icon className="h-5 w-5" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[15px] font-bold text-ink">
              {tx.gameName}
              {tx.variantName ? <span className="font-sans text-[13px] font-semibold text-ink-soft"> · {tx.variantName}</span> : null}
            </p>
            <p className="mt-0.5 truncate text-[12px] text-ink-soft">
              {tx.payer || "Walk-in"} · {meta.label} <span className="font-mono text-[10.5px] text-ink-faint">· {tx.txId}</span>
            </p>
          </div>
          <p className="shrink-0 font-display text-lg font-extrabold tabular-nums text-ink">
            {meta.payout ? "−" : ""}
            {formatINR(tx.amount)}
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral-soft/70 px-3.5 py-3 text-[12.5px] leading-relaxed text-negative-deep">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            The row stays in the ledger, marked <span className="font-bold">VOIDED</span> with your reason and the current time, and
            drops out of every total. If it carried a UTR, that UTR can be recorded again.
          </p>
        </div>

        <div>
          <label className="field-label" htmlFor="void-reason">
            Reason for the audit trail
          </label>
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {REASON_CHIPS.map((chip) => {
              const active = reason === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setReason(chip);
                    setError(null);
                  }}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30",
                    active ? "border-negative bg-negative text-white" : "border-line bg-surface text-ink-soft hover:border-coral/40 hover:text-negative-deep",
                  )}
                >
                  {chip}
                </button>
              );
            })}
          </div>
          <input
            id="void-reason"
            type="text"
            maxLength={240}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
            placeholder="Or type a short reason (e.g. keyed twice at peak rush)"
            className="input"
          />
        </div>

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
