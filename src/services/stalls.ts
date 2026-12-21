import { sql } from "kysely";
import { boolParam, fromDbBool, type AppDb } from "@/lib/db";
import type { GameTable, GameVariantTable, StallTable } from "@/lib/db/types";
import { toGameDTO } from "@/lib/dto";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/env";
import { decryptSecret, encryptSecret, generateId, generateWebhookSecret, hashSecret, secretPrefix } from "@/lib/crypto";
import { formatPaise } from "@/lib/money";
import type { GameDTO } from "@/lib/types";

export const MAX_NOTE_LENGTH = 240;

export interface VariantInput {
  name: string;
  selectable?: boolean;
  minAmount: number;
  maxAmount: number;
  fixedAmount?: number | null;
  multiplier: number;
  payoutNote?: string;
  sortOrder?: number;
}

export interface GameInput {
  name: string;
  description?: string;
  rulesText?: string;
  minAmount: number;
  maxAmount: number;
  defaultAmount: number;
  isSquadBundle?: boolean;
  bundleCount?: number;
  sortOrder?: number;
  active?: boolean;
  variants?: VariantInput[];
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "stall";
}

export async function getStallById(appDb: AppDb, stallId: string): Promise<StallTable | null> {
  const row = await appDb.db.selectFrom("stalls").selectAll().where("id", "=", stallId).executeTakeFirst();
  return row ?? null;
}

export async function getStallBySecret(appDb: AppDb, secret: string | null | undefined): Promise<StallTable | null> {
  if (!secret || typeof secret !== "string" || secret.trim().length < 8) return null;
  const hash = hashSecret(secret.trim());
  const row = await appDb.db.selectFrom("stalls").selectAll().where("webhook_secret_hash", "=", hash).executeTakeFirst();
  return row ?? null;
}

export function readStallSecret(stall: StallTable): string {
  try {
    return decryptSecret(stall.webhook_secret_enc, env().encryptionKey);
  } catch {
    return "";
  }
}

export function buildSecretFields(secret: string) {
  return {
    webhook_secret_hash: hashSecret(secret),
    webhook_secret_prefix: secretPrefix(secret),
    webhook_secret_enc: encryptSecret(secret, env().encryptionKey),
  };
}

export async function regenerateStallSecret(appDb: AppDb, stall: StallTable): Promise<string> {
  const secret = generateWebhookSecret();
  const fields = buildSecretFields(secret);
  await appDb.db.updateTable("stalls").set(fields).where("id", "=", stall.id).execute();
  return secret;
}

export async function listGameRows(appDb: AppDb, stallId: string, includeInactive = false): Promise<GameTable[]> {
  let query = appDb.db.selectFrom("games").selectAll().where("stall_id", "=", stallId);
  if (!includeInactive) query = query.where("active", "=", boolParam(true, appDb.dialect));
  const rows = await query.orderBy("sort_order", "asc").orderBy("name", "asc").execute();
  return rows;
}

export async function listGames(appDb: AppDb, stallId: string, includeInactive = false): Promise<GameDTO[]> {
  const games = await listGameRows(appDb, stallId, includeInactive);
  if (games.length === 0) return [];
  const variants = await appDb.db
    .selectFrom("game_variants")
    .selectAll()
    .where("stall_id", "=", stallId)
    .where("active", "=", boolParam(true, appDb.dialect))
    .orderBy("sort_order", "asc")
    .execute();
  const byGame = new Map<string, GameVariantTable[]>();
  for (const variant of variants) {
    const list = byGame.get(variant.game_id) ?? [];
    list.push(variant);
    byGame.set(variant.game_id, list);
  }
  return games.map((game) => toGameDTO(game, byGame.get(game.id) ?? []));
}

export type StarterTemplate = "carnival" | "blank";

/** Shared Panda Games configuration — also used by the onboarding "Carnival starter pack". */
export function starterGameInputs(): GameInput[] {
  return [
    {
      name: "Darts",
      description: "3 darts · beat the score to win",
      rulesText: "Level 1: 20+ pts → 1.2x payout · Level 2: 26+ pts → 1.5x · Level 3: 32+ pts → 2x",
      minAmount: 50,
      maxAmount: 200,
      defaultAmount: 50,
      isSquadBundle: false,
      bundleCount: 1,
      sortOrder: 1,
      variants: [
        { name: "Level 1 · 20+ pts", selectable: false, minAmount: 50, maxAmount: 200, multiplier: 1.2, payoutNote: "1.2x payout", sortOrder: 1 },
        { name: "Level 2 · 26+ pts", selectable: false, minAmount: 50, maxAmount: 200, multiplier: 1.5, payoutNote: "1.5x payout", sortOrder: 2 },
        { name: "Level 3 · 32+ pts", selectable: false, minAmount: 50, maxAmount: 200, multiplier: 2, payoutNote: "2x payout", sortOrder: 3 },
      ],
    },
    {
      name: "Cards",
      description: "Pick your call · 3 ways to win",
      rulesText: "Type / Suit → 1.5x · Number / Rank → 3x · Both / Exact Card (₹120 fixed) → 4x (₹480 win)",
      minAmount: 50,
      maxAmount: 200,
      defaultAmount: 50,
      isSquadBundle: false,
      bundleCount: 1,
      sortOrder: 2,
      variants: [
        { name: "Type / Suit", selectable: true, minAmount: 50, maxAmount: 200, multiplier: 1.5, payoutNote: "1.5x payout", sortOrder: 1 },
        { name: "Number / Rank", selectable: true, minAmount: 50, maxAmount: 200, multiplier: 3, payoutNote: "3x payout", sortOrder: 2 },
        { name: "Both / Exact Card", selectable: true, minAmount: 120, maxAmount: 120, fixedAmount: 120, multiplier: 4, payoutNote: "₹480 win · 4x payout", sortOrder: 3 },
      ],
    },
    {
      name: "Squad",
      description: "3 friends · each pays ₹40",
      rulesText: "Each friend pays ₹40 = ₹120 total, logged as 3 separate paid sales. Combined 120+ pts → ₹60 payout each (₹180 total).",
      minAmount: 40,
      maxAmount: 40,
      defaultAmount: 40,
      isSquadBundle: true,
      bundleCount: 3,
      sortOrder: 3,
      variants: [
        { name: "Combined 120+ pts", selectable: false, minAmount: 40, maxAmount: 40, fixedAmount: 40, multiplier: 1.5, payoutNote: "₹60 each · ₹180 total (1.5x)", sortOrder: 1 },
      ],
    },
  ];
}

function assertIntInRange(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new AppError(400, "VALIDATION_ERROR", `${field} must be a whole number between ${min} and ${max}`);
  }
  return value;
}

function cleanText(value: unknown, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new AppError(400, "VALIDATION_ERROR", "Invalid text value");
  const trimmed = value.trim();
  if (trimmed.length > max) throw new AppError(400, "VALIDATION_ERROR", `Text exceeds ${max} characters`);
  return trimmed;
}

export function validateGameInput(raw: unknown): Required<Pick<GameInput, "name" | "description" | "rulesText" | "minAmount" | "maxAmount" | "defaultAmount" | "isSquadBundle" | "bundleCount" | "sortOrder" | "active">> & { variants: Required<VariantInput>[] } {
  if (!raw || typeof raw !== "object") throw new AppError(400, "VALIDATION_ERROR", "Game payload is required");
  const input = raw as Record<string, unknown>;
  const name = cleanText(input.name, 40);
  if (name.length < 1) throw new AppError(400, "VALIDATION_ERROR", "Game name is required");
  if (name.toLowerCase() === "unassigned") throw new AppError(400, "VALIDATION_ERROR", "\"Unassigned\" is reserved");
  const minAmount = assertIntInRange(input.minAmount, "minAmount", 1, 50000);
  const maxAmount = assertIntInRange(input.maxAmount, "maxAmount", 1, 50000);
  if (maxAmount < minAmount) throw new AppError(400, "VALIDATION_ERROR", "maxAmount must be ≥ minAmount");
  const defaultAmount = assertIntInRange(input.defaultAmount ?? minAmount, "defaultAmount", minAmount, maxAmount);
  const isSquadBundle = Boolean(input.isSquadBundle);
  const bundleCount = isSquadBundle ? assertIntInRange(input.bundleCount ?? 2, "bundleCount", 2, 10) : 1;
  const sortOrder = typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder) ? Math.trunc(input.sortOrder) : 0;
  const active = input.active === undefined ? true : Boolean(input.active);

  const rawVariants = Array.isArray(input.variants) ? input.variants : [];
  const seen = new Set<string>();
  const variants = rawVariants.map((entry, index) => {
    if (!entry || typeof entry !== "object") throw new AppError(400, "VALIDATION_ERROR", "Invalid variant");
    const v = entry as Record<string, unknown>;
    const vName = cleanText(v.name, 40);
    if (!vName) throw new AppError(400, "VALIDATION_ERROR", "Option name is required");
    if (seen.has(vName.toLowerCase())) throw new AppError(400, "VALIDATION_ERROR", `Duplicate option name: ${vName}`);
    seen.add(vName.toLowerCase());
    const rawFixed = v.fixedAmount;
    const fixedAmount = rawFixed === null || rawFixed === undefined || rawFixed === "" ? null : assertIntInRange(Number(rawFixed), "fixedAmount", 1, 50000);
    const vMin = fixedAmount ?? assertIntInRange(v.minAmount, "option minAmount", 1, 50000);
    const vMax = fixedAmount ?? assertIntInRange(v.maxAmount, "option maxAmount", 1, 50000);
    if (vMax < vMin) throw new AppError(400, "VALIDATION_ERROR", `Option "${vName}": maxAmount must be ≥ minAmount`);
    const multiplier = typeof v.multiplier === "number" ? v.multiplier : Number(v.multiplier ?? 1);
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 100) {
      throw new AppError(400, "VALIDATION_ERROR", `Option "${vName}": multiplier must be between 0 and 100`);
    }
    return {
      name: vName,
      selectable: v.selectable === undefined ? false : Boolean(v.selectable),
      minAmount: vMin,
      maxAmount: vMax,
      fixedAmount,
      multiplier: Math.round(multiplier * 1000) / 1000,
      payoutNote: cleanText(v.payoutNote, 80),
      sortOrder: index + 1,
    };
  });

  return {
    name,
    description: cleanText(input.description, 120),
    rulesText: cleanText(input.rulesText, 500),
    minAmount,
    maxAmount,
    defaultAmount,
    isSquadBundle,
    bundleCount,
    sortOrder,
    active,
    variants,
  };
}

async function insertVariants(appDb: AppDb, stallId: string, gameId: string, variants: Required<VariantInput>[], now: string) {
  if (variants.length === 0) return;
  await appDb.db
    .insertInto("game_variants")
    .values(
      variants.map((variant) => ({
        id: generateId("var"),
        stall_id: stallId,
        game_id: gameId,
        name: variant.name,
        selectable: boolParam(Boolean(variant.selectable), appDb.dialect),
        min_amount: variant.minAmount,
        max_amount: variant.maxAmount,
        fixed_amount: variant.fixedAmount ?? null,
        multiplier: variant.multiplier,
        payout_note: variant.payoutNote ?? "",
        sort_order: variant.sortOrder ?? 0,
        active: boolParam(true, appDb.dialect),
        created_at: now,
      })),
    )
    .execute();
}

async function assertUniqueGameName(appDb: AppDb, stallId: string, name: string, excludeId?: string) {
  const existing = await appDb.db
    .selectFrom("games")
    .select(["id", "name"])
    .where("stall_id", "=", stallId)
    .execute();
  const duplicate = existing.find((g) => g.id !== excludeId && g.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (duplicate) throw new AppError(409, "GAME_NAME_TAKEN", `A game named "${duplicate.name}" already exists`);
}

export async function createGame(appDb: AppDb, stallId: string, raw: unknown): Promise<GameDTO> {
  const input = validateGameInput(raw);
  const now = new Date().toISOString();
  const gameId = generateId("game");
  await appDb.db.transaction().execute(async (trx) => {
    await assertUniqueGameName({ ...appDb, db: trx }, stallId, input.name);
    await trx
      .insertInto("games")
      .values({
        id: gameId,
        stall_id: stallId,
        name: input.name,
        description: input.description,
        rules_text: input.rulesText,
        min_amount: input.minAmount,
        max_amount: input.maxAmount,
        default_amount: input.defaultAmount,
        is_squad_bundle: boolParam(input.isSquadBundle, appDb.dialect),
        bundle_count: input.bundleCount,
        sort_order: input.sortOrder,
        active: boolParam(input.active, appDb.dialect),
        created_at: now,
        updated_at: now,
      })
      .execute();
    await insertVariants({ ...appDb, db: trx }, stallId, gameId, input.variants, now);
  });
  const games = await listGames(appDb, stallId, true);
  return games.find((g) => g.id === gameId)!;
}

export async function updateGame(appDb: AppDb, stallId: string, gameId: string, raw: unknown): Promise<GameDTO> {
  const input = validateGameInput(raw);
  const now = new Date().toISOString();
  await appDb.db.transaction().execute(async (trx) => {
    const existing = await trx.selectFrom("games").selectAll().where("id", "=", gameId).where("stall_id", "=", stallId).executeTakeFirst();
    if (!existing) throw new AppError(404, "GAME_NOT_FOUND", "Game not found");
    const txApp = { ...appDb, db: trx };
    await assertUniqueGameName(txApp, stallId, input.name, gameId);
    await trx
      .updateTable("games")
      .set({
        name: input.name,
        description: input.description,
        rules_text: input.rulesText,
        min_amount: input.minAmount,
        max_amount: input.maxAmount,
        default_amount: input.defaultAmount,
        is_squad_bundle: boolParam(input.isSquadBundle, appDb.dialect),
        bundle_count: input.bundleCount,
        sort_order: input.sortOrder,
        active: boolParam(input.active, appDb.dialect),
        updated_at: now,
      })
      .where("id", "=", gameId)
      .where("stall_id", "=", stallId)
      .execute();
    // Replace options. Historical transactions keep their variant_name snapshot and
    // their variant_id is set to NULL by the FK, so the ledger stays intact.
    await trx.deleteFrom("game_variants").where("game_id", "=", gameId).where("stall_id", "=", stallId).execute();
    await insertVariants(txApp, stallId, gameId, input.variants, now);
  });
  const games = await listGames(appDb, stallId, true);
  return games.find((g) => g.id === gameId)!;
}

export async function setGameActive(appDb: AppDb, stallId: string, gameId: string, active: boolean): Promise<GameDTO> {
  const now = new Date().toISOString();
  const result = await appDb.db
    .updateTable("games")
    .set({ active: boolParam(active, appDb.dialect), updated_at: now })
    .where("id", "=", gameId)
    .where("stall_id", "=", stallId)
    .executeTakeFirst();
  if (Number(result.numUpdatedRows) === 0) throw new AppError(404, "GAME_NOT_FOUND", "Game not found");
  const games = await listGames(appDb, stallId, true);
  return games.find((g) => g.id === gameId)!;
}

export interface CreateStallInput {
  ownerUserId: string;
  name: string;
  template?: StarterTemplate;
  currency?: string;
  webhookSecret?: string;
}

export async function createStall(appDb: AppDb, input: CreateStallInput): Promise<{ stall: StallTable; games: GameDTO[] }> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 80) {
    throw new AppError(400, "VALIDATION_ERROR", "Stall name must be between 2 and 80 characters");
  }
  const template: StarterTemplate = input.template === "blank" ? "blank" : "carnival";
  const currency = (input.currency || "INR").trim().toUpperCase().slice(0, 3);
  if (!/^[A-Z]{3}$/.test(currency)) throw new AppError(400, "VALIDATION_ERROR", "Currency must be a 3-letter ISO code");
  const now = new Date().toISOString();
  const stallId = generateId("stall");
  const secret = input.webhookSecret || generateWebhookSecret();
  const secretFields = buildSecretFields(secret);

  let slug = slugify(name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const taken = await appDb.db.selectFrom("stalls").select("id").where("slug", "=", slug).executeTakeFirst();
    if (!taken) break;
    slug = `${slugify(name).slice(0, 40)}-${generateId("x", 3).split("_")[1]}`;
  }

  const starter = template === "carnival" ? starterGameInputs() : [];

  await appDb.db.transaction().execute(async (trx) => {
    await trx
      .insertInto("stalls")
      .values({
        id: stallId,
        owner_user_id: input.ownerUserId,
        name,
        slug,
        currency,
        ...secretFields,
        created_at: now,
      })
      .execute();
    const txApp: AppDb = { ...appDb, db: trx };
    for (const rawGame of starter) {
      const game = validateGameInput(rawGame);
      const gameId = generateId("game");
      await trx
        .insertInto("games")
        .values({
          id: gameId,
          stall_id: stallId,
          name: game.name,
          description: game.description,
          rules_text: game.rulesText,
          min_amount: game.minAmount,
          max_amount: game.maxAmount,
          default_amount: game.defaultAmount,
          is_squad_bundle: boolParam(game.isSquadBundle, appDb.dialect),
          bundle_count: game.bundleCount,
          sort_order: game.sortOrder,
          active: boolParam(true, appDb.dialect),
          created_at: now,
          updated_at: now,
        })
        .execute();
      await insertVariants(txApp, stallId, gameId, game.variants, now);
    }
  });

  const stall = (await getStallById(appDb, stallId))!;
  const games = await listGames(appDb, stallId, false);
  return { stall, games };
}

export async function updateStallProfile(appDb: AppDb, stallId: string, raw: unknown): Promise<StallTable> {
  if (!raw || typeof raw !== "object") throw new AppError(400, "VALIDATION_ERROR", "Invalid payload");
  const body = raw as Record<string, unknown>;
  const patch: { name?: string; currency?: string } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (name.length < 2 || name.length > 80) throw new AppError(400, "VALIDATION_ERROR", "Stall name must be between 2 and 80 characters");
    patch.name = name;
  }
  if (body.currency !== undefined) {
    const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
    if (!/^[A-Z]{3}$/.test(currency)) throw new AppError(400, "VALIDATION_ERROR", "Currency must be a 3-letter ISO code");
    patch.currency = currency;
  }
  if (Object.keys(patch).length === 0) throw new AppError(400, "VALIDATION_ERROR", "Nothing to update");
  await appDb.db.updateTable("stalls").set(patch).where("id", "=", stallId).execute();
  return (await getStallById(appDb, stallId))!;
}

export { formatPaise };
