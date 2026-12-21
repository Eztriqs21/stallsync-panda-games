"use client";

import { Banknote, Gift, HandCoins, QrCode, Smartphone, type LucideIcon } from "lucide-react";
import { cn, modeLabel } from "@/lib/client-utils";
import type { TransactionDTO } from "@/lib/types";

export interface ModeMeta {
  label: string;
  Icon: LucideIcon;
  /** Pill styling for the mode badge. */
  badge: string;
  /** Rounded icon tile styling. */
  iconBox: string;
  /** True for PAYOUT rows (displayed with a minus sign, never revenue). */
  payout: boolean;
}

export function modeMeta(tx: Pick<TransactionDTO, "mode" | "type">): ModeMeta {
  if (tx.type === "PAYOUT") {
    return {
      label: tx.mode === "UPI_MANUAL" ? "Payout · UPI" : "Payout · Cash",
      Icon: HandCoins,
      badge: "bg-surface-2 text-ink",
      iconBox: "bg-surface-2 text-ink",
      payout: true,
    };
  }
  if (tx.type === "FREE_COUPON" || tx.mode === "FREE") {
    return {
      label: "Free play",
      Icon: Gift,
      badge: "bg-ink/[0.06] text-ink",
      iconBox: "bg-ink/[0.06] text-ink",
      payout: false,
    };
  }
  switch (tx.mode) {
    case "UPI_AUTO":
      return {
        label: modeLabel(tx.mode),
        Icon: QrCode,
        badge: "bg-leaf text-forest",
        iconBox: "bg-leaf text-forest",
        payout: false,
      };
    case "UPI_MANUAL":
      return {
        label: modeLabel(tx.mode),
        Icon: Smartphone,
        badge: "bg-sky-soft text-sky",
        iconBox: "bg-sky-soft text-sky",
        payout: false,
      };
    default:
      return {
        label: modeLabel(tx.mode),
        Icon: Banknote,
        badge: "bg-berry-soft text-berry",
        iconBox: "bg-berry-soft text-berry",
        payout: false,
      };
  }
}

export const LEDGER_FILTERS = [
  { value: "ALL", label: "All" },
  { value: "CASH", label: "Cash" },
  { value: "UPI_AUTO", label: "UPI Auto" },
  { value: "UPI_MANUAL", label: "UPI Manual" },
  { value: "FREE", label: "Free" },
  { value: "PAYOUT", label: "Payouts" },
] as const;

export type PaymentMode = "CASH" | "UPI_MANUAL";

/** Cash / UPI Manual segmented control shared by the register, bundle and payout forms. */
export function ModeToggle({
  value,
  onChange,
  disabled = false,
  compact = false,
  className,
}: {
  value: PaymentMode;
  onChange: (mode: PaymentMode) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const options: Array<{ value: PaymentMode; label: string; Icon: LucideIcon }> = [
    { value: "CASH", label: "Cash", Icon: Banknote },
    { value: "UPI_MANUAL", label: "UPI Manual", Icon: Smartphone },
  ];
  return (
    <div className={cn("grid grid-cols-2 gap-2", className)} role="group" aria-label="Payment mode">
      {options.map(({ value: optionValue, label, Icon }) => {
        const active = optionValue === value;
        return (
          <button
            key={optionValue}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(optionValue)}
            className={cn(
              "flex items-center justify-center gap-2 rounded-2xl border font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 disabled:opacity-50",
              compact ? "px-2.5 py-2 text-[12.5px]" : "px-3.5 py-3 text-sm",
              active
                ? "border-ink bg-ink text-primary shadow-sm shadow-ink/20"
                : "border-line bg-surface text-ink-soft hover:border-ink/25 hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Icon className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} strokeWidth={2.2} />
            {label}
          </button>
        );
      })}
    </div>
  );
}
