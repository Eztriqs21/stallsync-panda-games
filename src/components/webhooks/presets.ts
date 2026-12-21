import type { RawLogDTO } from "@/lib/types";

export interface WebhookPreset {
  key: string;
  /** Button headline, e.g. "GPay · ₹50 paid". */
  label: string;
  /** Notification app title, e.g. "Google Pay". */
  app: string;
  /** One-line preview of the notification body. */
  summary: string;
  /** Builds the notification title/text with a fresh UTR so each click is new. */
  build: (utr: string) => { title: string; text: string };
}

/**
 * Credited-payment presets → each click uses a fresh UTR, so it is ACCEPTED
 * unless the exact same alert is replayed (use the duplicate test for that).
 */
export const ACCEPTED_PRESETS: WebhookPreset[] = [
  {
    key: "gpay",
    label: "GPay · ₹50 paid",
    app: "Google Pay",
    summary: "Rahul Sharma paid you ₹50 · UPI Ref No …",
    build: (utr) => ({
      title: "Google Pay",
      text: `Rahul Sharma paid you ₹50 · UPI Ref No ${utr}`,
    }),
  },
  {
    key: "phonepe",
    label: "PhonePe · ₹120 paid",
    app: "PhonePe",
    summary: "Priya Nair paid you ₹120 · UTR …",
    build: (utr) => ({
      title: "PhonePe",
      text: `Priya Nair paid you ₹120 · UTR ${utr}`,
    }),
  },
  {
    key: "paytm",
    label: "Paytm · ₹200 received",
    app: "Paytm",
    summary: "You received ₹200 from Aarav Gupta via UPI Ref …",
    build: (utr) => ({
      title: "Paytm",
      text: `You received ₹200 from Aarav Gupta via UPI Ref ${utr}`,
    }),
  },
  {
    key: "hdfc",
    label: "HDFC Bank · ₹150 credited",
    app: "HDFC Bank",
    summary: "Rs.150.00 credited … from Meera Kapoor · Avl Bal stripped",
    build: (utr) => ({
      title: "HDFC Bank",
      text: `Rs.150.00 credited to a/c XX4321 on 20-12-26 from Meera Kapoor (UPI Ref No ${utr}). Avl Bal: Rs 12,450.75`,
    }),
  },
];

export interface IgnoredPreset {
  key: string;
  label: string;
  /** Expected parser reason code, shown on the button. */
  reason: string;
  app: string;
  title: string;
  text: string;
}

/** Noise the parser must reject-first (never logged as a sale). */
export const IGNORED_PRESETS: IgnoredPreset[] = [
  {
    key: "debit",
    label: "Debit alert",
    reason: "IS_DEBIT",
    app: "HDFC Bank",
    title: "HDFC Bank",
    text: "Rs.500.00 debited from a/c XX4321 to VPA rahul@okaxis on 20-12-26. Avl Bal: Rs 12,450.75",
  },
  {
    key: "otp",
    label: "OTP message",
    reason: "IS_OTP",
    app: "HDFC Bank",
    title: "HDFC Bank",
    text: "482913 is your OTP for UPI payment of Rs 500. Do not share it with anyone.",
  },
  {
    key: "promo",
    label: "Cashback promo",
    reason: "IS_PROMO_OR_REWARD",
    app: "Paytm",
    title: "Paytm",
    text: "Flat ₹50 cashback unlocked! Scratch card inside your Paytm app. Offer valid today.",
  },
  {
    key: "failed",
    label: "Failed payment",
    reason: "NOT_COMPLETED",
    app: "PhonePe",
    title: "PhonePe",
    text: "Your payment of ₹100 failed. Amount will be refunded in 3 working days.",
  },
  {
    key: "outgoing",
    label: "Outgoing payment",
    reason: "IS_OUTGOING_PAYMENT",
    app: "Google Pay",
    title: "Google Pay",
    text: "You paid ₹80 to Sharma Chai · UPI Ref No 004499008888",
  },
  {
    key: "request",
    label: "Collect request",
    reason: "IS_REQUEST_OR_MANDATE",
    app: "PhonePe",
    title: "PhonePe",
    text: "Rohit Sharma has requested ₹200. Tap to pay.",
  },
];

let utrCounter = 0;

/** Fresh 12-digit numeric UTR (keeps leading zeros as a string). */
export function makeUniqueUtr(): string {
  utrCounter = (utrCounter + 1) % 100;
  const stamp = String(Date.now()).slice(-6);
  return `0044${stamp}${String(utrCounter).padStart(2, "0")}`;
}

export const LOG_OUTCOME_STYLES: Record<string, string> = {
  ACCEPTED: "bg-leaf text-forest",
  DUPLICATE: "bg-berry-soft text-berry",
  IGNORED: "bg-surface-2 text-ink-soft",
  REJECTED: "bg-coral-soft text-negative-deep",
  ERROR: "bg-negative text-white",
};

export function outcomeStyle(outcome: string): string {
  return LOG_OUTCOME_STYLES[outcome] ?? "bg-surface-2 text-ink-soft";
}

export function summarizeLog(log: RawLogDTO): string {
  const parts: string[] = [];
  if (log.parsedAmount !== null) parts.push(`₹${log.parsedAmount.toLocaleString("en-IN")}`);
  if (log.parsedUtr) parts.push(`UTR ${log.parsedUtr}`);
  if (log.parsedPayer) parts.push(log.parsedPayer);
  return parts.join(" · ");
}
