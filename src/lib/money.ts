export const MIN_AMOUNT_PAISE = 100; // ₹1
export const MAX_AMOUNT_PAISE = 5_000_000; // ₹50,000

export type AmountResult =
  | { ok: true; paise: number }
  | { ok: false; error: "INVALID_AMOUNT" | "NEGATIVE_AMOUNT" | "AMOUNT_OUT_OF_RANGE"; message: string };

/**
 * Strictly parses a rupee amount and rounds half-up to paise (2 decimals).
 * Rejects negative numbers, negative strings ("-50"), NaN, Infinity, "12abc",
 * empty strings, booleans, zero and anything outside [1, 50000].
 */
export function parseAmountToPaise(input: unknown): AmountResult {
  let raw: string;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      return { ok: false, error: "INVALID_AMOUNT", message: "Amount must be a finite number" };
    }
    raw = Number.isInteger(input) ? String(input) : String(input);
    if (/e/i.test(raw)) raw = input.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
  } else if (typeof input === "string") {
    raw = input.trim();
  } else {
    return { ok: false, error: "INVALID_AMOUNT", message: "Amount is required" };
  }

  if (raw === "") return { ok: false, error: "INVALID_AMOUNT", message: "Amount is required" };
  if (raw.startsWith("-")) {
    return { ok: false, error: "NEGATIVE_AMOUNT", message: "Amount cannot be negative" };
  }
  const match = /^\+?(\d+)(?:\.(\d+))?$/.exec(raw);
  if (!match) {
    return { ok: false, error: "INVALID_AMOUNT", message: "Amount must be a valid number" };
  }

  const whole = Number(match[1]);
  const fraction = match[2] ?? "";
  const padded = `${fraction}000`;
  let paise = whole * 100 + Number(padded.slice(0, 2));
  // Third decimal digit decides half-up rounding.
  if (Number(padded[2] ?? "0") >= 5) paise += 1;

  if (!Number.isSafeInteger(paise)) {
    return { ok: false, error: "INVALID_AMOUNT", message: "Amount is too large" };
  }
  if (paise < MIN_AMOUNT_PAISE || paise > MAX_AMOUNT_PAISE) {
    return { ok: false, error: "AMOUNT_OUT_OF_RANGE", message: "Amount must be between ₹1 and ₹50,000" };
  }
  return { ok: true, paise };
}

/** Converts a DB numeric (string or number rupees) into integer paise. */
export function toPaise(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const str = typeof value === "number" ? String(value) : String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(str.trim());
  if (!match) return Math.round(Number(value) * 100) || 0;
  const sign = match[1] === "-" ? -1 : 1;
  const fraction = `${match[3] ?? ""}000`;
  const paise = Number(match[2]) * 100 + Number(fraction.slice(0, 2));
  const rounded = Number(fraction[2] ?? "0") >= 5 ? paise + 1 : paise;
  return sign * rounded;
}

/** Integer paise -> Number of rupees (e.g. 50.5). Safe for JSON summaries. */
export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

/** Integer paise -> fixed 2-decimal string for DB numeric columns and CSV. */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.round(paise));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function formatRupees(paise: number, opts: { compact?: boolean } = {}): string {
  const rupees = paise / 100;
  if (opts.compact && Math.abs(rupees) >= 100_000) {
    return `₹${(rupees / 100_000).toFixed(2).replace(/\.00$/, "")}L`;
  }
  const hasPaise = Math.abs(paise) % 100 !== 0;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function roundMultiplier(amountPaise: number, multiplier: number): number {
  return Math.round(amountPaise * multiplier);
}
