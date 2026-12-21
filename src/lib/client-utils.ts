export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly body?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function apiFetch<T = Record<string, unknown>>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "No connection — the entry was saved on this device and will sync automatically.");
  }
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const code = typeof data.error === "string" ? data.error : `HTTP_${res.status}`;
    const message = typeof data.message === "string" ? data.message : `Request failed (${res.status})`;
    throw new ApiError(res.status, code, message, data);
  }
  return data as T;
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "NETWORK_ERROR" || error.status === 0);
}

export function newRequestId(prefix = "req"): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}_${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

const IST = "Asia/Kolkata";

/* Intl formatters are expensive to construct — build each one once per page load. */
const inrFormatters = new Map<number, Intl.NumberFormat>();

function inrFormatter(minimumFractionDigits: number): Intl.NumberFormat {
  let formatter = inrFormatters.get(minimumFractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-IN", {
      minimumFractionDigits,
      maximumFractionDigits: 2,
    });
    inrFormatters.set(minimumFractionDigits, formatter);
  }
  return formatter;
}

const istTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const istDayFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST,
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export function formatINR(amount: number, opts: { decimals?: boolean; compact?: boolean } = {}): string {
  const value = Number.isFinite(amount) ? amount : 0;
  if (opts.compact && Math.abs(value) >= 100000) {
    return `₹${(value / 100000).toFixed(2).replace(/\.00$/, "")}L`;
  }
  const hasPaise = Math.abs(value * 100) % 100 !== 0;
  return `₹${inrFormatter(opts.decimals || hasPaise ? 2 : 0).format(value)}`;
}

/** Fixed IST so server-rendered and client-rendered timestamps always match. */
export function formatIstTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return istTimeFormatter.format(date).toUpperCase();
}

export function formatIstDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const day = istDayFormatter.format(date);
  return `${day}, ${formatIstTime(iso)}`;
}

export function formatIstDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return istDayFormatter.format(date);
}

export function relativeTime(iso: string, nowMs = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = Math.max(0, nowMs - then);
  const sec = Math.floor(diff / 1000);
  if (sec < 10) return "just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function titleCase(value: string): string {
  return value.replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
}

export function modeLabel(mode: string): string {
  switch (mode) {
    case "UPI_AUTO":
      return "UPI Auto";
    case "UPI_MANUAL":
      return "UPI Manual";
    case "CASH":
      return "Cash";
    case "FREE":
      return "Free";
    default:
      return mode;
  }
}

export function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
