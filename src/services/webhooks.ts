import { sql, type Transaction } from "kysely";
import type { AppDb } from "@/lib/db";
import type { DB, LogOutcome, RawWebhookLogTable, StallTable, TransactionTable } from "@/lib/db/types";
import { toRawLogDTO, toTransactionDTO } from "@/lib/dto";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/env";
import { generateId } from "@/lib/crypto";
import { getKeyedLock, getUtrCache, BusyError } from "@/lib/lock";
import { formatPaise, paiseToRupees } from "@/lib/money";
import { publishStallEvent } from "@/lib/realtime";
import { buildNoUtrFingerprint, parseUpiNotification, type IgnoreReason } from "@/lib/upi-parser";
import type { RawLogDTO } from "@/lib/types";
import { getStallBySecret } from "./stalls";

const DUPLICATE_WINDOW_MS = 90_000;
const MAX_RAW_TITLE = 300;
const MAX_RAW_TEXT = 4000;

export interface WebhookResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export interface ProcessWebhookInput {
  rawBody: string;
  headerSecret?: string | null;
  /** Injecting a clock makes 90-second dedup window deterministic in tests. */
  now?: Date;
}

const IGNORE_MESSAGES: Record<IgnoreReason, string> = {
  EMPTY_MESSAGE: "Notification text was empty",
  IS_DEBIT: "Debit alert — money leaving the account, not a sale",
  IS_OUTGOING_PAYMENT: "Outgoing payment — not incoming credit",
  NOT_COMPLETED: "Failed / declined / cancelled payment",
  STILL_PENDING: "Pending payment is not settled yet",
  IS_OTP: "OTP / security code alert",
  IS_PROMO_OR_REWARD: "Promotional / cashback / reward message",
  IS_REQUEST_OR_MANDATE: "Payment request, collect request or mandate",
  NO_CREDIT_KEYWORD: "No positive credit keyword found (received / credited / paid you …)",
  NO_AMOUNT: "No currency-anchored INR amount found",
  AMOUNT_OUT_OF_RANGE: "Amount is outside the accepted ₹1–₹50,000 range",
};

function truncate(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return null;
  const str = typeof value === "string" ? value : String(value);
  return str.slice(0, max);
}

function txIdForUpi(now: Date): string {
  const ts = now.getTime().toString(36).toUpperCase();
  const rand = generateId("x", 3).split("_")[1].toUpperCase();
  return `PG-UPI-${ts}-${rand}`;
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; message?: string; constraint?: string };
  const code = String(e?.code ?? "");
  if (code === "23505") return true;
  return code.startsWith("SQLITE_CONSTRAINT") && /unique/i.test(`${e?.message ?? ""}`);
}

function isBusyDbError(error: unknown): boolean {
  const e = error as { code?: string; message?: string };
  const code = String(e?.code ?? "");
  return (
    code === "40001" ||
    code === "40P01" ||
    code === "55P03" ||
    code === "SQLITE_BUSY" ||
    /database is locked|SQLITE_BUSY|could not serialize|deadlock/i.test(e?.message ?? "")
  );
}

function ignoredResponse(reason: IgnoreReason): WebhookResponse {
  return {
    status: 200,
    body: { ok: true, outcome: "IGNORED", reason, message: IGNORE_MESSAGES[reason] ?? "Ignored" },
  };
}

export async function listWebhookLogs(
  appDb: AppDb,
  stallId: string,
  options: { limit?: number; outcome?: string | null } = {},
): Promise<{ logs: RawLogDTO[]; stats: Record<string, number> }> {
  const rawLimit = Number(options.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 200;
  const outcome = (options.outcome ?? "").trim().toUpperCase();
  const allowed = new Set(["ACCEPTED", "DUPLICATE", "IGNORED", "REJECTED", "ERROR"]);

  let query = appDb.db.selectFrom("raw_webhook_logs").selectAll().where("stall_id", "=", stallId);
  if (outcome && allowed.has(outcome)) query = query.where("outcome", "=", outcome as LogOutcome);
  const rows = await query.orderBy("created_at", "desc").orderBy("id", "desc").limit(limit).execute();

  const grouped = await appDb.db
    .selectFrom("raw_webhook_logs")
    .select(["outcome", sql<number>`count(*)`.as("count")])
    .where("stall_id", "=", stallId)
    .groupBy("outcome")
    .execute();
  const stats: Record<string, number> = { total: 0, accepted: 0, duplicate: 0, ignored: 0, rejected: 0, error: 0 };
  for (const row of grouped) {
    const count = Number(row.count);
    stats[row.outcome.toLowerCase()] = count;
    stats.total += count;
  }
  return { logs: rows.map(toRawLogDTO), stats };
}

export async function getWebhookLogById(appDb: AppDb, stallId: string, id: number): Promise<RawWebhookLogTable | null> {
  const row = await appDb.db.selectFrom("raw_webhook_logs").selectAll().where("id", "=", id).where("stall_id", "=", stallId).executeTakeFirst();
  return row ?? null;
}

interface LogInsert {
  stallId: string | null;
  outcome: LogOutcome;
  reason: string;
  source: string | null;
  rawTitle: string | null;
  rawText: string | null;
  parsedAmountPaise?: number | null;
  parsedUtr?: string | null;
  parsedPayer?: string | null;
  txId?: string | null;
  requestId?: string | null;
  createdAt: string;
}

async function insertLog(appDb: AppDb, entry: LogInsert, trx?: Transaction<DB>): Promise<number> {
  const executor = trx ?? appDb.db;
  const result = await executor
    .insertInto("raw_webhook_logs")
    .values({
      stall_id: entry.stallId,
      created_at: entry.createdAt,
      outcome: entry.outcome,
      reason: entry.reason,
      source: entry.source,
      raw_title: entry.rawTitle,
      raw_text: entry.rawText,
      parsed_amount: entry.parsedAmountPaise === null || entry.parsedAmountPaise === undefined ? null : formatPaise(entry.parsedAmountPaise),
      parsed_utr: entry.parsedUtr ?? null,
      parsed_payer: entry.parsedPayer ?? null,
      tx_id: entry.txId ?? null,
      request_id: entry.requestId ?? null,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return Number(result.id);
}

/**
 * Full UPI webhook pipeline:
 * JSON parse → secret auth → parser → lock → dedup → atomic log + transaction → live publish.
 * Every outcome except malformed raw HTTP failures is recorded in raw_webhook_logs.
 */
export async function processUpiWebhook(appDb: AppDb, input: ProcessWebhookInput): Promise<WebhookResponse> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const headerSecret = input.headerSecret?.trim() || null;
  const rawBody = typeof input.rawBody === "string" ? input.rawBody : "";

  // ── 1. Parse JSON (accepts application/json or text/plain) ───────────────
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch {
    payload = null;
  }

  if (!payload) {
    // Best effort: attach malformed-payload logs to a stall only if the header key is valid.
    let stall: StallTable | null = null;
    if (headerSecret) stall = await getStallBySecret(appDb, headerSecret);
    await insertLog(appDb, {
      stallId: stall?.id ?? null,
      outcome: "REJECTED",
      reason: "INVALID_JSON",
      source: "json",
      rawTitle: null,
      rawText: truncate(rawBody, MAX_RAW_TEXT),
      createdAt: nowIso,
    });
    if (stall) publishStallEvent(stall.id, "log", { outcome: "REJECTED" });
    return {
      status: 400,
      body: { ok: false, outcome: "REJECTED", error: "INVALID_JSON", reason: "INVALID_JSON", message: "Request body must be a JSON object" },
    };
  }

  const bodySecret = typeof payload.secret === "string" ? payload.secret.trim() : "";
  const suppliedSecret = bodySecret || headerSecret || "";
  const rawTitle = payload.title === undefined || payload.title === null ? "" : String(payload.title);
  const rawText = payload.text === undefined || payload.text === null ? "" : String(payload.text);
  const source = truncate(payload.source ?? "api", 40) || "api";

  // ── 2. Authentication (revocable stall webhook secret) ───────────────────
  const stall = suppliedSecret ? await getStallBySecret(appDb, suppliedSecret) : null;
  if (!stall) {
    await insertLog(appDb, {
      stallId: null,
      outcome: "REJECTED",
      reason: "UNAUTHORIZED",
      source,
      rawTitle: truncate(rawTitle, MAX_RAW_TITLE),
      rawText: truncate(rawText, MAX_RAW_TEXT),
      createdAt: nowIso,
    });
    return {
      status: 401,
      body: { ok: false, outcome: "REJECTED", error: "UNAUTHORIZED", reason: "UNAUTHORIZED", message: "Missing or invalid webhook secret" },
    };
  }

  // ── 3. Parse notification ────────────────────────────────────────────────
  const parsed = parseUpiNotification(rawTitle, rawText);
  const logTitle = truncate(rawTitle, MAX_RAW_TITLE);
  const logText = truncate(rawText, MAX_RAW_TEXT);

  if (!parsed.accepted || parsed.amountPaise === null) {
    const reason = (parsed.reason === "ACCEPTED" ? "NO_AMOUNT" : parsed.reason) as IgnoreReason;
    await insertLog(appDb, {
      stallId: stall.id,
      outcome: "IGNORED",
      reason,
      source,
      rawTitle: logTitle,
      rawText: logText,
      createdAt: nowIso,
    });
    publishStallEvent(stall.id, "log", { outcome: "IGNORED", reason });
    return ignoredResponse(reason);
  }

  const amountPaise = parsed.amountPaise;
  const utr = parsed.utr;
  const payer = parsed.payer || "UPI Customer";
  const fingerprint = utr ? `UTR:${utr}` : await buildNoUtrFingerprint(amountPaise, parsed.normalizedText);
  const lockKey = `${stall.id}:${utr ? `utr:${utr}` : `fp:${fingerprint}`}`;
  const timeoutMs = env().webhookLockTimeoutMs;

  const duplicateResponse = async (
    reason: "DUPLICATE_UTR" | "DUPLICATE_FINGERPRINT",
    existingTxId: string | null,
    trx?: Transaction<DB>,
  ): Promise<WebhookResponse> => {
    await insertLog(
      appDb,
      {
        stallId: stall.id,
        outcome: "DUPLICATE",
        reason,
        source,
        rawTitle: logTitle,
        rawText: logText,
        parsedAmountPaise: amountPaise,
        parsedUtr: utr,
        parsedPayer: parsed.payer,
        txId: null,
        createdAt: nowIso,
      },
      trx,
    );
    return {
      status: 200,
      body: {
        ok: true,
        outcome: "DUPLICATE",
        reason,
        message:
          reason === "DUPLICATE_UTR"
            ? "This UTR is already recorded as an active transaction"
            : "An identical alert (same amount + text) was already recorded within 90 seconds",
        duplicateOf: existingTxId,
        parsed: { amount: paiseToRupees(amountPaise), utr, payer: parsed.payer },
      },
    };
  };

  // ── 4. Fast UTR cache check (DB remains authoritative) ───────────────────
  const cache = getUtrCache();
  if (utr && cache.has(stall.id, utr)) {
    const existing = await appDb.db
      .selectFrom("transactions")
      .select(["tx_id"])
      .where("stall_id", "=", stall.id)
      .where("utr", "=", utr)
      .where("status", "=", "ACTIVE")
      .executeTakeFirst();
    if (existing) {
      const response = await duplicateResponse("DUPLICATE_UTR", existing.tx_id);
      publishStallEvent(stall.id, "log", { outcome: "DUPLICATE", reason: "DUPLICATE_UTR" });
      return response;
    }
    cache.delete(stall.id, utr);
  }

  // ── 5. Keyed lock + DB transaction (dedup check & insert are atomic) ─────
  try {
    const response = await getKeyedLock().runExclusive(
      lockKey,
      async () => {
        try {
          return await appDb.db.transaction().execute(async (trx) => {
            if (appDb.dialect === "postgres") {
              const lock = await sql<{ locked: boolean }>`select pg_try_advisory_xact_lock(hashtextextended(${lockKey}, 0)) as locked`.execute(trx);
              if (!lock.rows[0]?.locked) throw new BusyError();
            }

            // Durable duplicate checks.
            if (utr) {
              const dup = await trx
                .selectFrom("transactions")
                .select(["tx_id"])
                .where("stall_id", "=", stall.id)
                .where("utr", "=", utr)
                .where("status", "=", "ACTIVE")
                .executeTakeFirst();
              if (dup) return { response: await duplicateResponse("DUPLICATE_UTR", dup.tx_id, trx), accepted: false };
            } else {
              const cutoff = new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString();
              const dup = await trx
                .selectFrom("transactions")
                .select(["tx_id"])
                .where("stall_id", "=", stall.id)
                .where("fingerprint", "=", fingerprint)
                .where("status", "=", "ACTIVE")
                .where("created_at", ">=", cutoff)
                .where("created_at", "<=", new Date(now.getTime() + 60_000).toISOString())
                .orderBy("created_at", "desc")
                .executeTakeFirst();
              if (dup) return { response: await duplicateResponse("DUPLICATE_FINGERPRINT", dup.tx_id, trx), accepted: false };
            }

            const newTxId = txIdForUpi(now);
            const logId = await insertLog(
              appDb,
              {
                stallId: stall.id,
                outcome: "ACCEPTED",
                reason: "ACCEPTED",
                source,
                rawTitle: logTitle,
                rawText: logText,
                parsedAmountPaise: amountPaise,
                parsedUtr: utr,
                parsedPayer: parsed.payer,
                txId: newTxId,
                createdAt: nowIso,
              },
              trx,
            );

            await trx
              .insertInto("transactions")
              .values({
                tx_id: newTxId,
                stall_id: stall.id,
                created_at: nowIso,
                recorded_at: nowIso,
                type: "SALE",
                mode: "UPI_AUTO",
                game_id: null,
                game_name: "Unassigned",
                variant_id: null,
                variant_name: null,
                amount: formatPaise(amountPaise),
                payer,
                utr,
                status: "ACTIVE",
                void_reason: null,
                voided_at: null,
                fingerprint,
                client_request_id: null,
                note: parsed.payer ? "Auto-detected UPI credit" : "Auto-detected UPI credit · payer not parsed",
                raw_log_id: logId,
                created_by: `webhook:${source}`,
              })
              .execute();

            const row = (await trx.selectFrom("transactions").selectAll().where("tx_id", "=", newTxId).executeTakeFirstOrThrow()) as TransactionTable;
            return {
              response: {
                status: 201,
                body: {
                  ok: true,
                  outcome: "ACCEPTED",
                  reason: "ACCEPTED",
                  txId: newTxId,
                  transaction: toTransactionDTO(row),
                  parsed: {
                    amount: paiseToRupees(amountPaise),
                    utr,
                    payer: parsed.payer,
                    assignedGame: "Unassigned",
                    mode: "UPI_AUTO",
                  },
                  message: `Logged ₹${paiseToRupees(amountPaise)} UPI credit${utr ? ` · UTR ${utr}` : " (no UTR — fingerprint dedup)"}`,
                },
              } as WebhookResponse,
              accepted: true,
            };
          });
        } catch (error) {
          if (error instanceof BusyError) throw error;
          if (isUniqueViolation(error)) {
            // Another process inserted the same UTR between our check and insert.
            const dup = utr
              ? await appDb.db
                  .selectFrom("transactions")
                  .select(["tx_id"])
                  .where("stall_id", "=", stall.id)
                  .where("utr", "=", utr)
                  .where("status", "=", "ACTIVE")
                  .executeTakeFirst()
              : null;
            return { response: await duplicateResponse(utr ? "DUPLICATE_UTR" : "DUPLICATE_FINGERPRINT", dup?.tx_id ?? null), accepted: false };
          }
          if (isBusyDbError(error)) throw new BusyError();
          throw error;
        }
      },
      timeoutMs,
    );

    if (response.accepted) {
      if (utr) cache.add(stall.id, utr);
      publishStallEvent(stall.id, "transaction", { action: "upi_auto", txId: response.response.body.txId });
      publishStallEvent(stall.id, "log", { outcome: "ACCEPTED" });
    } else {
      publishStallEvent(stall.id, "log", { outcome: "DUPLICATE" });
    }
    return response.response;
  } catch (error) {
    const busy = error instanceof BusyError || isBusyDbError(error);
    const reason = busy ? "BUSY" : "INTERNAL_ERROR";
    try {
      await insertLog(appDb, {
        stallId: stall.id,
        outcome: "ERROR",
        reason,
        source,
        rawTitle: logTitle,
        rawText: logText,
        parsedAmountPaise: amountPaise,
        parsedUtr: utr,
        parsedPayer: parsed.payer,
        createdAt: nowIso,
      });
      publishStallEvent(stall.id, "log", { outcome: "ERROR", reason });
    } catch (logError) {
      console.error("[stallsync] failed to write ERROR webhook log", logError);
    }
    if (busy) {
      return {
        status: 409,
        headers: { "Retry-After": "1" },
        body: {
          ok: false,
          outcome: "ERROR",
          error: "BUSY",
          reason: "BUSY",
          retryable: true,
          message: "Another request is being processed for this payment. Retry in a second.",
        },
      };
    }
    console.error("[stallsync] webhook processing failed", error);
    return {
      status: 500,
      body: { ok: false, outcome: "ERROR", error: "INTERNAL_ERROR", reason: "INTERNAL_ERROR", message: "Webhook processing failed safely; retry is safe." },
    };
  }
}

/** Used by the simulator/tests to check raw webhook auth separately. */
export async function authenticateWebhook(appDb: AppDb, secret: string | null | undefined): Promise<StallTable | null> {
  return getStallBySecret(appDb, secret ?? "");
}

export function webhookErrorResponse(error: unknown): WebhookResponse {
  if (error instanceof AppError) {
    return { status: error.status, body: { ok: false, outcome: "REJECTED", error: error.code, message: error.message } };
  }
  return { status: 500, body: { ok: false, outcome: "ERROR", error: "INTERNAL_ERROR" } };
}
