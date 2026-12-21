import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { AppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { AppError, jsonError } from "@/lib/errors";
import type { TransactionDTO } from "@/lib/types";
import { assertSameOrigin, describeAuth, resolveAuth, type AuthContext } from "@/services/auth";

export function okJson(data: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json({ ok: true, ...data }, { status });
}

export async function readJsonObject(req: Request): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new AppError(400, "INVALID_JSON", "Could not read request body");
  }
  if (!text.trim()) throw new AppError(400, "INVALID_JSON", "Request body is required");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppError(400, "INVALID_JSON", "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

export function bodySecretFrom(body: Record<string, unknown> | null | undefined): string | null {
  return body && typeof body.secret === "string" ? body.secret : null;
}

export interface AuthOptions {
  bodySecret?: string | null;
  allowSecret?: boolean;
  sessionOnly?: boolean;
  requireStall?: boolean;
}

/** Cookie session (owner) or stall API key (x-webhook-secret / Bearer / body.secret). */
export async function authenticateApi(req: NextRequest | Request, appDb: AppDb, options: AuthOptions = {}): Promise<AuthContext & { stall: NonNullable<AuthContext["stall"]> }> {
  const allowSecret = options.sessionOnly ? false : options.allowSecret !== false;
  const auth = await resolveAuth(req, appDb, { allowSecret, bodySecret: options.bodySecret ?? null });
  if (!auth || !auth.stall) {
    throw new AppError(401, "UNAUTHORIZED", "Sign in or supply a valid stall secret");
  }
  if (auth.kind === "session") assertSameOrigin(req);
  return auth as AuthContext & { stall: NonNullable<AuthContext["stall"]> };
}

export function actorOf(auth: AuthContext): string {
  return describeAuth(auth);
}

export function stallJson(stall: AuthContext["stall"]) {
  return stall ? toStallDTO(stall) : null;
}

export function fail(error: unknown, headers?: Record<string, string>): NextResponse {
  const res = jsonError(error);
  if (headers) {
    for (const [key, value] of Object.entries(headers)) res.headers.set(key, value);
  }
  return res as NextResponse;
}

export function csvCell(value: unknown, protect = true): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  // Prevent spreadsheet formula injection without touching numeric-looking values.
  if (protect && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

export const CSV_COLUMNS = [
  "tx_id",
  "created_at",
  "type",
  "mode",
  "game_name",
  "variant_name",
  "amount",
  "currency",
  "payer",
  "utr",
  "status",
  "void_reason",
  "voided_at",
  "note",
  "fingerprint",
  "client_request_id",
] as const;

export function transactionsToCsv(transactions: TransactionDTO[], currency = "INR"): string {
  const lines: string[] = [CSV_COLUMNS.join(",")];
  for (const t of transactions) {
    const cells = [
      csvCell(t.txId, false),
      csvCell(t.createdAt, false),
      csvCell(t.type, false),
      csvCell(t.mode, false),
      csvCell(t.gameName),
      csvCell(t.variantName),
      csvCell(t.amount.toFixed(2), false),
      csvCell(currency, false),
      csvCell(t.payer),
      csvCell(t.utr ?? "", false), // preserve leading zeros and optional leading '+'
      csvCell(t.status, false),
      csvCell(t.voidReason),
      csvCell(t.voidedAt ?? "", false),
      csvCell(t.note),
      csvCell(t.fingerprint),
      csvCell(t.clientRequestId ?? "", false),
    ];
    lines.push(cells.join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
