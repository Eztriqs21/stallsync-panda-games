import { MAX_AMOUNT_PAISE, MIN_AMOUNT_PAISE } from "./money";

export type IgnoreReason =
  | "EMPTY_MESSAGE"
  | "IS_DEBIT"
  | "IS_OUTGOING_PAYMENT"
  | "NOT_COMPLETED"
  | "STILL_PENDING"
  | "IS_OTP"
  | "IS_PROMO_OR_REWARD"
  | "IS_REQUEST_OR_MANDATE"
  | "NO_CREDIT_KEYWORD"
  | "NO_AMOUNT"
  | "AMOUNT_OUT_OF_RANGE";

export interface UpiParseResult {
  accepted: boolean;
  /** "ACCEPTED" or the precise IGNORED reason code. */
  reason: "ACCEPTED" | IgnoreReason;
  amountPaise: number | null;
  amount: number | null;
  utr: string | null;
  payer: string | null;
  /** Cleaned body text used for extraction (balance suffixes removed). */
  cleanedText: string;
  /** Body text, lowercased, balance-stripped, whitespace-collapsed. */
  normalizedText: string;
}

/**
 * Rule 1 — reject FIRST. Tested case-insensitively against combined title + text.
 * Order matters: a failed outgoing payment reports NOT_COMPLETED (failed comes after outgoing),
 * a "will be debited" alert reports IS_DEBIT. The negative lookahead keeps
 * "paid to your account" / "paid to you" as valid credits.
 */
const REJECT_RULES: Array<{ reason: IgnoreReason; pattern: RegExp }> = [
  {
    reason: "IS_DEBIT",
    pattern: /\b(debited|debit|withdrawn|spent|purchase at)\b/i,
  },
  {
    reason: "IS_OUTGOING_PAYMENT",
    pattern: /\b(you paid|paid\s+to\s+(?!you(?:r|\b))|sent\s*(?:₹|rs\.?|inr)\s*[\d,]+|transferred to|transfer to)\b/i,
  },
  {
    reason: "NOT_COMPLETED",
    pattern: /\b(failed|declined|unsuccessful|cancelled|canceled|rejected|reversed)\b/i,
  },
  {
    reason: "STILL_PENDING",
    pattern: /\b(pending|processing|initiated|in progress)\b/i,
  },
  {
    reason: "IS_OTP",
    pattern: /\b(otp|one time password|verification code|cvv|pin)\b/i,
  },
  {
    reason: "IS_PROMO_OR_REWARD",
    pattern: /\b(cashback|scratch card|reward points?|coupon|voucher|discount|promo|offer|win up to|flat\s*(?:₹|rs\.?))\b/i,
  },
  {
    reason: "IS_REQUEST_OR_MANDATE",
    pattern: /\b(requested|collect request|payment request|has requested|bill due|reminder|autopay|mandate|will be debited)\b/i,
  },
];

/** Rule 2 — strip balance suffixes BEFORE any amount extraction. */
export const BALANCE_SUFFIX_RE =
  /\b(?:avl\.?\s*bal(?:ance)?|available\s+balance|current\s+balance|updated\s+balance|bal\.?)\s*:?-?\s*(?:(?:₹|rs\.?|inr)\s*)?[\d,]+(?:\.\d{1,2})?/gi;

/** Rule 3 — positive credit keywords. */
const CREDIT_KEYWORD_RE =
  /\b(received|credited|paid you|has paid you|paid to you|paid to your account|sent you|deposited|payment received|money received|incoming upi)\b/i;

/** Rule 4 — currency-anchored INR amounts only. */
const AMOUNT_CURRENCY_FIRST_RE = /(?<![a-z])(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.\d+)?)/i;
const AMOUNT_CURRENCY_AFTER_RE = /([0-9][0-9,]*(?:\.\d+)?)\s*(?:inr|rupees?)\b/i;

/** Rule 5 — labelled UTR / reference IDs, 10–22 alphanumerics, preserved as strings. */
const UTR_RE =
  /\b(?:utr(?:\s*(?:no\.?|number|id))?|upi\s*ref(?:erence)?\s*(?:no\.?|number|id)?|ref(?:erence)?\s*(?:no\.?|number|id)|txn\s*(?:id|no\.?|number)|transaction\s*(?:id|no\.?|number))\s*[:#\-]?\s*([a-z0-9]{10,22})\b/i;

/** Rule 6 — payer extraction. */
const START_PAYER_RE =
  /(?:^|[:•>\-]\s*)([A-Za-z][A-Za-z.'’\-]*(?:\s+[A-Za-z][A-Za-z.'’\-]*){0,3})\s+(?:has\s+)?(?:paid|sent)\s+(?:you|to\s+you|to\s+your\s+account)\b/i;

const FROM_PAYER_RE =
  /\bfrom\s+([A-Za-z][A-Za-z.'’\-]*(?:\s+[A-Za-z][A-Za-z.'’\-]*){0,4}?)(?=\s+(?:on|via|using|to|for|through|with|at|by|ref|utr|txn|transaction|upi|a\/c|ac|account|bank|₹|rs\.?|inr|\d)\b|\s*[\(\)\n,;|]|\s*[-–—]\s*|\s*$)/i;

const BY_PAYER_RE =
  /\bby\s+([A-Za-z][A-Za-z.'’\-]*(?:\s+[A-Za-z][A-Za-z.'’\-]*){0,4}?)(?=\s+(?:on|via|using|to|for|through|with|at|from|ref|utr|txn|transaction|upi|a\/c|ac|account|bank|₹|rs\.?|inr|\d)\b|\s*[\(\)\n,;|]|\s*[-–—]\s*|\s*$)/i;

const NON_PAYER_NAMES = new Set([
  "google pay",
  "gpay",
  "googlepay",
  "phonepe",
  "phone pe",
  "paytm",
  "amazon pay",
  "amazonpay",
  "bhim",
  "upi",
  "upi customer",
  "bank",
  "your bank",
  "hdfc bank",
  "sbi",
  "state bank of india",
  "icici bank",
  "axis bank",
  "kotak bank",
  "yes bank",
  "idfc first bank",
  "bank of baroda",
  "punjab national bank",
  "pnb",
  "union bank",
  "canara bank",
  "your account",
  "account",
  "the bank",
  "credit alert",
  "payment received",
  "money received",
  "incoming upi",
  "unknown",
  "notification",
  "notifications",
  "sms",
  "inbox",
  "alert",
]);

const TRAILING_CONNECTORS = new Set(["has", "have", "from", "by", "via", "on", "at", "to", "for", "of"]);

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function stripBalanceSuffix(text: string): string {
  return text.replace(BALANCE_SUFFIX_RE, " ").replace(/\s+/g, " ").trim();
}

export function normalizeForFingerprint(text: string): string {
  return stripBalanceSuffix(cleanText(text)).toLowerCase().replace(/\s+/g, " ").trim();
}

function sanitizePayer(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let candidate = raw
    .replace(/\s+/g, " ")
    .replace(/^[\s"'“”‘’.,;:\-]+|[\s"'“”‘’.,;:\-]+$/g, "")
    .trim();
  if (!candidate) return null;

  // Drop dangling connectors such as "Rahul has" or "Rahul from".
  const tokens = candidate.split(" ");
  while (tokens.length > 1 && TRAILING_CONNECTORS.has(tokens[tokens.length - 1].toLowerCase().replace(/[^a-z]/g, ""))) {
    tokens.pop();
  }
  candidate = tokens.join(" ").trim();
  if (!candidate) return null;
  if (NON_PAYER_NAMES.has(candidate.toLowerCase())) return null;
  if (/\b(account|bank|balance|upi|gpay|paytm|phonepe|amazon pay)\b/i.test(candidate)) return null;
  // A payer label should contain at least one letter and at most 60 chars.
  if (!/[A-Za-z]/.test(candidate) || candidate.length > 60) return null;
  return candidate;
}

function extractPayerFromSource(source: string): string | null {
  if (!source) return null;
  const start = START_PAYER_RE.exec(source);
  if (start) {
    const payer = sanitizePayer(start[1]);
    if (payer) return payer;
    // The start pattern matched (e.g. "Google Pay paid you") — never fall through to
    // harvest an app title as a person's name.
    return null;
  }
  const from = FROM_PAYER_RE.exec(source);
  if (from) {
    const payer = sanitizePayer(from[1]);
    if (payer) return payer;
  }
  const by = BY_PAYER_RE.exec(source);
  if (by) {
    const payer = sanitizePayer(by[1]);
    if (payer) return payer;
  }
  return null;
}

/** Extracts payer from the body text FIRST, then falls back to title + text. */
export function extractPayer(title: string, text: string): string | null {
  const fromBody = extractPayerFromSource(text);
  if (fromBody) return fromBody;
  return extractPayerFromSource(`${title} ${text}`.trim());
}

function extractUtr(title: string, text: string): string | null {
  const match = UTR_RE.exec(text) ?? UTR_RE.exec(`${title} ${text}`);
  return match ? match[1].toUpperCase() : null;
}

function parseAnchoredAmount(cleanedBody: string, cleanedAll: string): { ok: true; paise: number } | { ok: false; reason: "NO_AMOUNT" | "AMOUNT_OUT_OF_RANGE" } {
  let raw: string | null = null;

  for (const source of [cleanedBody, cleanedAll]) {
    const match = AMOUNT_CURRENCY_FIRST_RE.exec(source) ?? AMOUNT_CURRENCY_AFTER_RE.exec(source);
    if (match) {
      raw = match[1];
      break;
    }
  }
  if (!raw) return { ok: false, reason: "NO_AMOUNT" };

  const normalized = raw.replace(/,/g, "");
  const parts = /^(\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!parts) return { ok: false, reason: "NO_AMOUNT" };

  const whole = Number(parts[1]);
  const fractionDigits = parts[2] ?? "";
  const fraction = `${fractionDigits}00`.slice(0, 2);
  let paise = whole * 100 + Number(fraction);
  // Half-up rounding if a bank SMS ever prints more than two decimals.
  if (Number(fractionDigits[2] ?? "0") >= 5) paise += 1;
  if (!Number.isSafeInteger(paise) || paise < MIN_AMOUNT_PAISE || paise > MAX_AMOUNT_PAISE) {
    return { ok: false, reason: "AMOUNT_OUT_OF_RANGE" };
  }
  return { ok: true, paise };
}

/**
 * Parses an Indian bank / UPI app notification.
 * Pure & deterministic. Deduplication and persistence happen in the webhook service.
 */
export function parseUpiNotification(rawTitle: unknown, rawText: unknown): UpiParseResult {
  const title = cleanText(rawTitle);
  const text = typeof rawText === "string" ? rawText.replace(/\s+/g, " ").trim() : "";
  const combined = `${title} ${text}`.trim();

  const base: Omit<UpiParseResult, "accepted" | "reason"> = {
    amountPaise: null,
    amount: null,
    utr: null,
    payer: null,
    cleanedText: stripBalanceSuffix(text),
    normalizedText: normalizeForFingerprint(text),
  };

  if (!text) {
    return { ...base, accepted: false, reason: "EMPTY_MESSAGE" };
  }

  // 1. Rejections first, on combined title + text.
  for (const rule of REJECT_RULES) {
    if (rule.pattern.test(combined)) {
      return { ...base, accepted: false, reason: rule.reason };
    }
  }

  // 2. Strip balance suffixes before any amount parsing.
  const cleanedTitle = stripBalanceSuffix(title);
  const cleanedBody = stripBalanceSuffix(text);
  const cleanedAll = `${cleanedTitle} ${cleanedBody}`.trim();

  // 3. Require a positive credit keyword.
  if (!CREDIT_KEYWORD_RE.test(cleanedAll)) {
    return { ...base, accepted: false, reason: "NO_CREDIT_KEYWORD" };
  }

  // 4. Extract currency-anchored INR amount.
  const amount = parseAnchoredAmount(cleanedBody, cleanedAll);
  if (!amount.ok) {
    return { ...base, accepted: false, reason: amount.reason };
  }

  // 5. UTR as a string (leading zeros preserved).
  const utr = extractUtr(title, text);

  // 6. Payer from body first, fallback to title + text.
  const payer = extractPayer(title, text);

  return {
    accepted: true,
    reason: "ACCEPTED",
    amountPaise: amount.paise,
    amount: amount.paise / 100,
    utr,
    payer,
    cleanedText: cleanedBody,
    normalizedText: normalizeForFingerprint(text),
  };
}

/** Builds a webhook fingerprint for alerts without a UTR. */
export async function buildNoUtrFingerprint(amountPaise: number, normalizedText: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return `FP:${createHash("sha256").update(`${amountPaise}|${normalizedText}`, "utf8").digest("hex")}`;
}
