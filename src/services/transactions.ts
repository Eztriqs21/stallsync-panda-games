import { sql } from "kysely";
import type { AppDb } from "@/lib/db";
import type { GameTable, GameVariantTable, StallTable, TransactionTable, TxMode } from "@/lib/db/types";
import { fromDbBool } from "@/lib/db";
import { toTransactionDTO } from "@/lib/dto";
import { AppError } from "@/lib/errors";
import { generateId } from "@/lib/crypto";
import { getUtrCache } from "@/lib/lock";
import { formatPaise, parseAmountToPaise, paiseToRupees, toPaise } from "@/lib/money";
import { publishStallEvent } from "@/lib/realtime";
import { computeSummary } from "@/lib/summary";
import type { DashboardResponse, GameSummaryRow, Summary, TransactionDTO } from "@/lib/types";
import { MAX_NOTE_LENGTH } from "./stalls";

const MANUAL_MODES = new Set(["CASH", "UPI_MANUAL"]);
const ALL_FILTER_MODES = new Set(["UPI_AUTO", "UPI_MANUAL", "CASH", "FREE", "PAYOUT"]);

function txId(prefix: "UPI" | "UPIU" | "CASH" | "FREE" | "OUT"): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = generateId("x", 3).split("_")[1].toUpperCase();
  return `PG-${prefix}-${ts}-${rand}`;
}

export function normalizeClientRequestId(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    throw new AppError(400, "CLIENT_REQUEST_ID_REQUIRED", "clientRequestId is required to make this request idempotent");
  }
  if (typeof value !== "string") throw new AppError(400, "VALIDATION_ERROR", "clientRequestId must be a string");
  const id = value.trim();
  if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(id)) {
    throw new AppError(400, "VALIDATION_ERROR", "clientRequestId may contain letters, numbers, . _ : - (max 128 chars)");
  }
  return id;
}

export function sanitizeNote(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new AppError(400, "VALIDATION_ERROR", "note must be text");
  const note = value.replace(/\s+/g, " ").trim();
  if (note.length > MAX_NOTE_LENGTH) {
    throw new AppError(400, "NOTE_TOO_LONG", `Note must be ${MAX_NOTE_LENGTH} characters or fewer`);
  }
  return note;
}

function sanitizePayer(value: unknown, fallback: string, max = 80): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") throw new AppError(400, "VALIDATION_ERROR", "payer must be text");
  const payer = value.replace(/\s+/g, " ").trim().slice(0, max);
  return payer || fallback;
}

function sanitizeUtr(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new AppError(400, "VALIDATION_ERROR", "utr must be text");
  const utr = value.trim();
  if (!utr) return null;
  if (!/^[A-Za-z0-9]{4,40}$/.test(utr)) {
    throw new AppError(400, "INVALID_UTR", "UTR must be 4–40 letters/numbers (leading zeros are preserved)");
  }
  return utr.toUpperCase();
}

/** Offline entries may arrive later; keep original sale time within sane bounds. */
function resolveCreatedAt(value: unknown, now: Date): string {
  if (typeof value === "string" && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      const diff = parsed.getTime() - now.getTime();
      const sevenDays = 7 * 24 * 60 * 60 * 1000;
      if (diff <= 5 * 60 * 1000 && diff >= -sevenDays) return parsed.toISOString();
    }
  }
  return now.toISOString();
}

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; message?: string; constraint?: string };
  const code = String(e?.code ?? "");
  return code === "23505" || code.startsWith("SQLITE_CONSTRAINT");
}

function uniqueTarget(error: unknown): "client" | "utr" | "unknown" {
  const e = error as { message?: string; constraint?: string };
  const text = `${e?.message ?? ""} ${e?.constraint ?? ""}`;
  if (/client_request/i.test(text)) return "client";
  if (/utr/i.test(text)) return "utr";
  return "unknown";
}

export interface GameSelection {
  game: GameTable | null;
  variant: GameVariantTable | null;
}

async function findGameByIdentifier(appDb: AppDb, stallId: string, identifier: unknown): Promise<GameTable | null> {
  if (identifier === undefined || identifier === null) return null;
  if (typeof identifier !== "string") throw new AppError(400, "INVALID_GAME", "Invalid game identifier");
  const value = identifier.trim();
  if (!value) return null;
  if (value.toLowerCase() === "unassigned") return null;

  const byId = await appDb.db.selectFrom("games").selectAll().where("id", "=", value).where("stall_id", "=", stallId).executeTakeFirst();
  if (byId) return byId;
  const all = await appDb.db.selectFrom("games").selectAll().where("stall_id", "=", stallId).execute();
  const byName = all.find((g) => g.name.trim().toLowerCase() === value.toLowerCase());
  return byName ?? null;
}

async function resolveGame(
  appDb: AppDb,
  stallId: string,
  body: Record<string, unknown>,
  opts: { allowMissing?: boolean; allowInactive?: boolean; requireActive?: boolean } = {},
): Promise<GameTable | null> {
  const identifier = body.gameId ?? body.game ?? body.gameName;
  if (identifier === undefined || identifier === null || (typeof identifier === "string" && (!identifier.trim() || identifier.trim().toLowerCase() === "unassigned"))) {
    if (opts.allowMissing) return null;
    throw new AppError(400, "INVALID_GAME", "A valid game is required");
  }
  const game = await findGameByIdentifier(appDb, stallId, identifier);
  if (!game) throw new AppError(400, "INVALID_GAME", `Game "${String(identifier)}" was not found for this stall`);
  if (!fromDbBool(game.active) && !opts.allowInactive && opts.requireActive !== false) {
    throw new AppError(400, "INVALID_GAME", `Game "${game.name}" is inactive. Enable it in Games & Setup first.`);
  }
  return game;
}

async function resolveVariant(
  appDb: AppDb,
  stallId: string,
  game: GameTable | null,
  body: Record<string, unknown>,
  mode: "sale" | "payout",
): Promise<GameVariantTable | null> {
  if (!game) {
    if (body.variantId || body.variantName) throw new AppError(400, "INVALID_VARIANT", "A variant needs a game");
    return null;
  }
  const activeVariants = await appDb.db
    .selectFrom("game_variants")
    .selectAll()
    .where("stall_id", "=", stallId)
    .where("game_id", "=", game.id)
    .where("active", "=", appDb.dialect === "postgres" ? true : 1)
    .orderBy("sort_order", "asc")
    .execute();

  const requestedId = typeof body.variantId === "string" ? body.variantId.trim() : "";
  const requestedName = typeof body.variantName === "string" ? body.variantName.trim().toLowerCase() : "";

  if (requestedId || requestedName) {
    const variant = activeVariants.find(
      (v) => (requestedId && v.id === requestedId) || (requestedName && v.name.toLowerCase() === requestedName),
    );
    if (!variant) throw new AppError(400, "INVALID_VARIANT", "Selected option does not belong to this game");
    if (mode === "sale" && !fromDbBool(variant.selectable)) {
      throw new AppError(400, "INVALID_VARIANT", "Selected option is informational and cannot be attached to a sale");
    }
    return variant;
  }

  if (mode === "sale") {
    // Default to the first selectable sale option (e.g. Cards → Type / Suit).
    return activeVariants.find((v) => fromDbBool(v.selectable)) ?? null;
  }
  return null;
}

function variantSnapshot(variant: GameVariantTable | null): { variant_id: string | null; variant_name: string | null } {
  return { variant_id: variant?.id ?? null, variant_name: variant?.name ?? null };
}

function assertWithinVariant(paise: number, variant: GameVariantTable) {
  const min = variant.fixed_amount ? variant.fixed_amount * 100 : variant.min_amount * 100;
  const max = variant.fixed_amount ? variant.fixed_amount * 100 : variant.max_amount * 100;
  if (paise < min || paise > max) {
    throw new AppError(
      400,
      "AMOUNT_OUT_OF_RANGE",
      variant.fixed_amount
        ? `"${variant.name}" has a fixed stake of ₹${variant.fixed_amount}`
        : `"${variant.name}" accepts ₹${variant.min_amount}–₹${variant.max_amount}`,
    );
  }
}

function assertWithinGame(paise: number, game: GameTable) {
  if (paise < game.min_amount * 100 || paise > game.max_amount * 100) {
    throw new AppError(400, "AMOUNT_OUT_OF_RANGE", `"${game.name}" accepts ₹${game.min_amount}–₹${game.max_amount}`);
  }
}

export interface MutationResult {
  transaction?: TransactionDTO;
  idempotent: boolean;
}

export interface ManualSaleInput {
  body: Record<string, unknown>;
  actor: string;
}

/**
 * POST /api/transactions — manual Cash / UPI Manual sale, or FREE_COUPON.
 * Idempotent on (stall_id, clientRequestId).
 */
export async function createManualTransaction(appDb: AppDb, stall: StallTable, input: ManualSaleInput): Promise<{ transaction: TransactionDTO; idempotent: boolean }> {
  const body = input.body ?? {};
  const clientRequestId = normalizeClientRequestId(body.clientRequestId);
  const isFree = body.isFree === true || body.type === "FREE_COUPON" || body.isFree === "true";

  let type: "SALE" | "FREE_COUPON";
  let mode: TxMode;
  let paise: number;

  if (isFree) {
    type = "FREE_COUPON";
    mode = "FREE";
    paise = 0;
  } else {
    type = "SALE";
    const rawMode = typeof body.mode === "string" ? body.mode.trim().toUpperCase() : "CASH";
    if (!MANUAL_MODES.has(rawMode)) {
      throw new AppError(400, "INVALID_MODE", "Manual entries accept mode CASH or UPI_MANUAL");
    }
    mode = rawMode as TxMode;
    const amount = parseAmountToPaise(body.amount);
    if (!amount.ok) throw new AppError(400, amount.error, amount.message);
    paise = amount.paise;
  }

  const game = await resolveGame(appDb, stall.id, body, { allowMissing: true });
  if (isFree) {
    if (!game) throw new AppError(400, "INVALID_GAME", "Choose the game for this free play");
    if (fromDbBool(game.is_squad_bundle)) {
      throw new AppError(400, "FREE_PLAY_NOT_ALLOWED", "4+1 free play is valid on single ₹50 games, not the Squad bundle");
    }
  } else if (game && fromDbBool(game.is_squad_bundle)) {
    throw new AppError(400, "USE_BUNDLE_ENDPOINT", "Squad sales must be registered with the bundle shortcut (3 separate ₹40 sales)");
  }

  const variant = await resolveVariant(appDb, stall.id, game, body, "sale");
  if (type === "SALE") {
    if (variant) assertWithinVariant(paise, variant);
    else if (game) assertWithinGame(paise, game);
  }

  const note = sanitizeNote(body.note);
  const payer = sanitizePayer(body.payer, isFree ? "Loyalty 4+1" : "Walk-in");
  const utr = isFree ? null : sanitizeUtr(body.utr);
  const now = new Date();
  const nowIso = now.toISOString();
  const createdAt = resolveCreatedAt(body.clientCreatedAt ?? body.createdAt, now);
  const gameName = game?.name ?? "Unassigned";
  const finalNote = isFree ? note || "4+1 Free Play (capped at ₹50 game)" : note;

  const sameShape = (row: TransactionTable): boolean => {
    const existingPaise = toPaise(row.amount);
    if (row.type !== type) return false;
    if (row.mode !== mode) return false;
    if (existingPaise !== paise) return false;
    if ((row.game_id ?? null) !== (game?.id ?? null)) return false;
    if (utr !== null && row.utr !== utr) return false;
    return true;
  };

  const findExisting = async () =>
    appDb.db.selectFrom("transactions").selectAll().where("stall_id", "=", stall.id).where("client_request_id", "=", clientRequestId).executeTakeFirst();

  const existing = await findExisting();
  if (existing) {
    if (!sameShape(existing)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId was already used with a different payload");
    return { transaction: toTransactionDTO(existing), idempotent: true };
  }

  const newId = txId(mode === "CASH" ? "CASH" : mode === "UPI_MANUAL" ? "UPIU" : "FREE");
  try {
    await appDb.db
      .insertInto("transactions")
      .values({
        tx_id: newId,
        stall_id: stall.id,
        created_at: createdAt,
        recorded_at: nowIso,
        type,
        mode,
        game_id: game?.id ?? null,
        game_name: gameName,
        ...variantSnapshot(variant),
        amount: formatPaise(paise),
        payer,
        utr,
        status: "ACTIVE",
        void_reason: null,
        voided_at: null,
        fingerprint: `REQ:${clientRequestId}`,
        client_request_id: clientRequestId,
        note: finalNote,
        raw_log_id: null,
        created_by: input.actor,
      })
      .execute();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const target = uniqueTarget(error);
    if (target === "utr") throw new AppError(409, "DUPLICATE_UTR", "An active transaction already uses this UTR");
    // Lost a concurrent idempotency race — return the winner's row.
    const raced = await findExisting();
    if (raced) {
      if (!sameShape(raced)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId was already used with a different payload");
      return { transaction: toTransactionDTO(raced), idempotent: true };
    }
    throw new AppError(409, "DUPLICATE_TRANSACTION", "This transaction conflicts with an existing record");
  }

  publishStallEvent(stall.id, "transaction", { txId: newId, action: "created" });
  const row = (await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", newId).executeTakeFirst())!;
  return { transaction: toTransactionDTO(row), idempotent: false };
}

/**
 * POST /api/transactions/bundle — atomic Squad ×N shortcut.
 * 1 tap creates N separate SALE rows (each at the per-friend price) inside one DB transaction.
 */
export async function createBundleTransaction(
  appDb: AppDb,
  stall: StallTable,
  input: { body: Record<string, unknown>; actor: string },
): Promise<{ transactions: TransactionDTO[]; total: number; idempotent: boolean }> {
  const body = input.body ?? {};
  const clientRequestId = normalizeClientRequestId(body.clientRequestId);
  const rawMode = typeof body.mode === "string" ? body.mode.trim().toUpperCase() : "CASH";
  if (!MANUAL_MODES.has(rawMode)) throw new AppError(400, "INVALID_MODE", "Bundle entries accept mode CASH or UPI_MANUAL");
  const mode = rawMode as TxMode;

  let game: GameTable | null;
  const identifier = body.gameId ?? body.game ?? body.gameName;
  if (identifier === undefined || identifier === null || (typeof identifier === "string" && !identifier.trim())) {
    game =
      (await appDb.db
        .selectFrom("games")
        .selectAll()
        .where("stall_id", "=", stall.id)
        .where("is_squad_bundle", "=", appDb.dialect === "postgres" ? true : 1)
        .orderBy("sort_order", "asc")
        .executeTakeFirst()) ?? null;
    if (!game) throw new AppError(400, "INVALID_BUNDLE_GAME", "No squad bundle game is configured for this stall");
  } else {
    game = await resolveGame(appDb, stall.id, body, {});
    if (!game || !fromDbBool(game.is_squad_bundle)) {
      throw new AppError(400, "INVALID_BUNDLE_GAME", "Selected game is not a squad bundle");
    }
  }
  if (!fromDbBool(game.active)) throw new AppError(400, "INVALID_GAME", "Squad game is inactive");

  const count = game.bundle_count;
  if (count < 2 || count > 10) throw new AppError(400, "INVALID_BUNDLE_GAME", "Bundle count must be between 2 and 10");
  const perFriendPaise = parseAmountToPaise(game.default_amount);
  if (!perFriendPaise.ok) throw new AppError(400, "INVALID_BUNDLE_GAME", "Squad price is misconfigured");
  const perFriend = perFriendPaise.paise;
  const totalPaise = perFriend * count;
  if (totalPaise > 5_000_000) throw new AppError(400, "AMOUNT_OUT_OF_RANGE", "Bundle total exceeds ₹50,000");

  const payerBase = sanitizePayer(body.payer, "Squad");
  const note = sanitizeNote(body.note) || `Squad ×${count} · ₹${game.default_amount} × ${count} friends`;
  const now = new Date();
  const nowIso = now.toISOString();
  const baseCreatedMs = new Date(resolveCreatedAt(body.clientCreatedAt ?? body.createdAt, now)).getTime();
  const rowClientIds = Array.from({ length: count }, (_, i) => `${clientRequestId}:${i + 1}`);

  const findExistingBundle = async () =>
    appDb.db
      .selectFrom("transactions")
      .selectAll()
      .where("stall_id", "=", stall.id)
      .where("client_request_id", "in", rowClientIds)
      .orderBy("client_request_id", "asc")
      .execute();

  const validateReplay = (rows: TransactionTable[], idempotent: boolean) => {
    if (rows.length !== count) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId conflicts with a partially recorded bundle");
    const consistent = rows.every(
      (r) => r.type === "SALE" && r.mode === mode && r.game_id === game!.id && toPaise(r.amount) === perFriend,
    );
    if (!consistent) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId was already used with a different payload");
    return { transactions: rows.map(toTransactionDTO), total: paiseToRupees(totalPaise), idempotent };
  };

  const existing = await findExistingBundle();
  if (existing.length > 0) return validateReplay(existing, true);

  const recordedAt = nowIso;
  const prefix = mode === "CASH" ? "CASH" : "UPIU";
  try {
    await appDb.db.transaction().execute(async (trx) => {
      for (let i = 0; i < count; i++) {
        const rowId = txId(prefix);
        await trx
          .insertInto("transactions")
          .values({
            tx_id: rowId,
            stall_id: stall.id,
            created_at: new Date(baseCreatedMs + i).toISOString(),
            recorded_at: recordedAt,
            type: "SALE",
            mode,
            game_id: game!.id,
            game_name: game!.name,
            variant_id: null,
            variant_name: null,
            amount: formatPaise(perFriend),
            payer: `${payerBase} · Player ${i + 1}/${count}`,
            utr: null,
            status: "ACTIVE",
            void_reason: null,
            voided_at: null,
            fingerprint: `REQ:${rowClientIds[i]}`,
            client_request_id: rowClientIds[i],
            note,
            raw_log_id: null,
            created_by: input.actor,
          })
          .execute();
      }
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // A concurrent double-tap won the race; return its bundle atomically.
    const raced = await findExistingBundle();
    if (raced.length > 0) return validateReplay(raced, true);
    throw new AppError(409, "DUPLICATE_TRANSACTION", "Bundle conflicts with an existing record");
  }

  publishStallEvent(stall.id, "transaction", { action: "bundle", count, game: game.name });
  const rows = await findExistingBundle();
  return { transactions: rows.map(toTransactionDTO), total: paiseToRupees(totalPaise), idempotent: false };
}

/** POST /api/payouts — winner payout logged as a PAYOUT row. Idempotent on clientRequestId. */
export async function createPayout(
  appDb: AppDb,
  stall: StallTable,
  input: { body: Record<string, unknown>; actor: string },
): Promise<{ transaction: TransactionDTO; idempotent: boolean }> {
  const body = input.body ?? {};
  const clientRequestId = normalizeClientRequestId(body.clientRequestId);
  const rawMode = typeof body.mode === "string" ? body.mode.trim().toUpperCase() : "CASH";
  if (!MANUAL_MODES.has(rawMode)) throw new AppError(400, "INVALID_MODE", "Payout mode must be CASH or UPI_MANUAL");
  const mode = rawMode as TxMode;

  const parsed = parseAmountToPaise(body.amount);
  if (!parsed.ok) throw new AppError(400, parsed.error, parsed.message);
  const paise = parsed.paise;

  const game = await resolveGame(appDb, stall.id, body, { allowMissing: true });
  const variant = await resolveVariant(appDb, stall.id, game, body, "payout");
  const note = sanitizeNote(body.note);
  const payer = sanitizePayer(body.payer ?? body.winner, "Winner");
  const now = new Date();
  const nowIso = now.toISOString();
  const createdAt = resolveCreatedAt(body.clientCreatedAt ?? body.createdAt, now);

  const sameShape = (row: TransactionTable): boolean => {
    if (row.type !== "PAYOUT") return false;
    if (row.mode !== mode) return false;
    if (toPaise(row.amount) !== paise) return false;
    if ((row.game_id ?? null) !== (game?.id ?? null)) return false;
    return true;
  };
  const findExisting = async () =>
    appDb.db.selectFrom("transactions").selectAll().where("stall_id", "=", stall.id).where("client_request_id", "=", clientRequestId).executeTakeFirst();

  const existing = await findExisting();
  if (existing) {
    if (!sameShape(existing)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId was already used with a different payload");
    return { transaction: toTransactionDTO(existing), idempotent: true };
  }

  const newId = txId("OUT");
  try {
    await appDb.db
      .insertInto("transactions")
      .values({
        tx_id: newId,
        stall_id: stall.id,
        created_at: createdAt,
        recorded_at: nowIso,
        type: "PAYOUT",
        mode,
        game_id: game?.id ?? null,
        game_name: game?.name ?? "Unassigned",
        ...variantSnapshot(variant),
        amount: formatPaise(paise),
        payer,
        utr: null,
        status: "ACTIVE",
        void_reason: null,
        voided_at: null,
        fingerprint: `REQ:${clientRequestId}`,
        client_request_id: clientRequestId,
        note: note || variant?.name || "",
        raw_log_id: null,
        created_by: input.actor,
      })
      .execute();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await findExisting();
    if (raced) {
      if (!sameShape(raced)) throw new AppError(409, "IDEMPOTENCY_CONFLICT", "clientRequestId was already used with a different payload");
      return { transaction: toTransactionDTO(raced), idempotent: true };
    }
    throw new AppError(409, "DUPLICATE_TRANSACTION", "Payout conflicts with an existing record");
  }

  publishStallEvent(stall.id, "transaction", { txId: newId, action: "payout" });
  const row = (await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", newId).executeTakeFirst())!;
  return { transaction: toTransactionDTO(row), idempotent: false };
}

/** PATCH /api/transactions/:txId/assign-game */
export async function assignTransactionGame(
  appDb: AppDb,
  stall: StallTable,
  rawTxId: string,
  raw: Record<string, unknown>,
  actor: string,
): Promise<TransactionDTO> {
  const txIdValue = rawTxId.trim();
  const body = raw ?? {};
  const game = await resolveGame(appDb, stall.id, body, {});
  if (!game) throw new AppError(400, "INVALID_GAME", "Choose a game to assign");

  const existing = await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txIdValue).where("stall_id", "=", stall.id).executeTakeFirst();
  if (!existing) throw new AppError(404, "TRANSACTION_NOT_FOUND", "Transaction not found");
  if (existing.status === "VOIDED") throw new AppError(409, "TX_VOIDED", "Voided transactions cannot be reassigned");
  if (existing.type !== "SALE") throw new AppError(400, "NOT_ASSIGNABLE", "Only SALE transactions can be assigned to a game");
  if (existing.game_id === game.id) return toTransactionDTO(existing);

  const now = new Date().toISOString();
  await appDb.db.transaction().execute(async (trx) => {
    await trx
      .updateTable("transactions")
      .set({ game_id: game.id, game_name: game.name, variant_id: null, variant_name: null })
      .where("tx_id", "=", txIdValue)
      .where("stall_id", "=", stall.id)
      .execute();
    await trx
      .insertInto("audit_events")
      .values({ stall_id: stall.id, tx_id: txIdValue, action: "GAME_ASSIGNED", detail: `${existing.game_name} → ${game.name} by ${actor}`, created_at: now })
      .execute();
  });

  publishStallEvent(stall.id, "transaction", { txId: txIdValue, action: "assigned", game: game.name });
  const updated = (await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txIdValue).executeTakeFirst())!;
  return toTransactionDTO(updated);
}

/** POST /api/transactions/:txId/void — soft void only; rows are never hard-deleted. */
export async function voidTransaction(
  appDb: AppDb,
  stall: StallTable,
  rawTxId: string,
  raw: Record<string, unknown>,
  actor: string,
): Promise<{ transaction: TransactionDTO; alreadyVoided: boolean }> {
  const txIdValue = rawTxId.trim();
  const body = raw ?? {};
  const rawReason = body.reason ?? body.void_reason ?? body.voidReason;
  if (rawReason !== undefined && rawReason !== null && typeof rawReason !== "string") {
    throw new AppError(400, "VALIDATION_ERROR", "Void reason must be text");
  }
  const reason = sanitizeNote(rawReason) || "No reason provided";

  const existing = await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txIdValue).where("stall_id", "=", stall.id).executeTakeFirst();
  if (!existing) throw new AppError(404, "TRANSACTION_NOT_FOUND", "Transaction not found");
  if (existing.status === "VOIDED") return { transaction: toTransactionDTO(existing), alreadyVoided: true };

  const now = new Date().toISOString();
  try {
    await appDb.db.transaction().execute(async (trx) => {
      const res = await trx
        .updateTable("transactions")
        .set({ status: "VOIDED", void_reason: reason, voided_at: now })
        .where("tx_id", "=", txIdValue)
        .where("stall_id", "=", stall.id)
        .where("status", "=", "ACTIVE")
        .executeTakeFirst();
      if (Number(res.numUpdatedRows) === 0) throw new AppError(409, "TX_VOIDED", "Transaction was already voided");
      await trx
        .insertInto("audit_events")
        .values({ stall_id: stall.id, tx_id: txIdValue, action: "TX_VOIDED", detail: `${reason} · by ${actor}`, created_at: now })
        .execute();
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "TX_VOIDED") {
      const current = await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txIdValue).executeTakeFirst();
      if (current) return { transaction: toTransactionDTO(current), alreadyVoided: true };
    }
    throw error;
  }

  if (existing.utr) getUtrCache().delete(stall.id, existing.utr);
  publishStallEvent(stall.id, "transaction", { txId: txIdValue, action: "voided" });
  const updated = (await appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txIdValue).executeTakeFirst())!;
  return { transaction: toTransactionDTO(updated), alreadyVoided: false };
}

export interface DashboardFilter {
  limit?: number;
  mode?: string | null;
  includeVoided?: boolean;
}

function parseFilters(filter: DashboardFilter = {}) {
  const rawLimit = Number(filter.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.trunc(rawLimit), 500) : 100;
  const mode = (filter.mode ?? "").trim().toUpperCase();
  if (mode && mode !== "ALL" && !ALL_FILTER_MODES.has(mode)) {
    throw new AppError(400, "INVALID_MODE", "mode must be one of ALL, CASH, UPI_AUTO, UPI_MANUAL, FREE, PAYOUT");
  }
  return { limit, mode: mode === "ALL" ? "" : mode, includeVoided: Boolean(filter.includeVoided) };
}

async function fetchFilteredTransactions(appDb: AppDb, stallId: string, mode: string, includeVoided: boolean, limit: number | null) {
  let query = appDb.db.selectFrom("transactions").selectAll().where("stall_id", "=", stallId);
  if (!includeVoided) query = query.where("status", "=", "ACTIVE");
  if (mode === "PAYOUT") {
    query = query.where("type", "=", "PAYOUT");
  } else if (mode === "FREE") {
    query = query.where("type", "=", "FREE_COUPON");
  } else if (mode === "CASH" || mode === "UPI_MANUAL") {
    query = query.where("type", "=", "SALE").where("mode", "=", mode);
  } else if (mode === "UPI_AUTO") {
    query = query.where("type", "=", "SALE").where("mode", "=", "UPI_AUTO");
  }
  query = query.orderBy("created_at", "desc").orderBy("tx_id", "desc");
  if (limit !== null) query = query.limit(limit);
  return query.execute();
}

export async function getSummary(appDb: AppDb, stallId: string): Promise<Summary> {
  const rows = await appDb.db
    .selectFrom("transactions")
    .select(["type", "mode", "status", "game_name", "amount"])
    .where("stall_id", "=", stallId)
    .execute();
  const games = await appDb.db.selectFrom("games").select(["name"]).where("stall_id", "=", stallId).orderBy("sort_order", "asc").execute();
  return computeSummary(rows, games.map((g) => g.name));
}

export async function getDashboard(appDb: AppDb, stall: StallTable, filter: DashboardFilter = {}): Promise<Omit<DashboardResponse, "stall"> & { stall: StallTable }> {
  const filters = parseFilters(filter);
  const [summary, rows] = await Promise.all([
    getSummary(appDb, stall.id),
    fetchFilteredTransactions(appDb, stall.id, filters.mode, filters.includeVoided, filters.limit),
  ]);
  return {
    ok: true,
    stall,
    summary,
    transactions: rows.map(toTransactionDTO),
    filters,
    generatedAt: new Date().toISOString(),
  };
}

export async function getTransactionsForExport(appDb: AppDb, stallId: string, includeVoided: boolean): Promise<TransactionTable[]> {
  let query = appDb.db.selectFrom("transactions").selectAll().where("stall_id", "=", stallId);
  if (!includeVoided) query = query.where("status", "=", "ACTIVE");
  return query.orderBy("created_at", "asc").orderBy("tx_id", "asc").limit(100_000).execute();
}

export async function getVoidedTransactions(appDb: AppDb, stallId: string): Promise<TransactionDTO[]> {
  const rows = await appDb.db
    .selectFrom("transactions")
    .selectAll()
    .where("stall_id", "=", stallId)
    .where("status", "=", "VOIDED")
    .orderBy("voided_at", "desc")
    .execute();
  return rows.map(toTransactionDTO);
}

export async function getAuditEvents(appDb: AppDb, stallId: string, limit = 50): Promise<Array<{ id: number; txId: string | null; action: string; detail: string; createdAt: string }>> {
  const rows = await appDb.db
    .selectFrom("audit_events")
    .selectAll()
    .where("stall_id", "=", stallId)
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(limit)
    .execute();
  return rows.map((r) => ({ id: Number(r.id), txId: r.tx_id, action: r.action, detail: r.detail, createdAt: r.created_at }));
}

export async function getGameBreakdown(appDb: AppDb, stallId: string): Promise<Record<string, GameSummaryRow>> {
  return (await getSummary(appDb, stallId)).byGame;
}

/** Small helper used by tests/diagnostics. */
export async function countTransactions(appDb: AppDb, stallId: string): Promise<number> {
  const row = await appDb.db
    .selectFrom("transactions")
    .select(sql<number>`count(*)`.as("count"))
    .where("stall_id", "=", stallId)
    .executeTakeFirst();
  return Number(row?.count ?? 0);
}
