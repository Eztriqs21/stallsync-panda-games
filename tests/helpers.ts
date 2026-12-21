import { createAppDb, type AppDb } from "@/lib/db";
import type { StallTable as StallRow } from "@/lib/db/types";
import { generateId } from "@/lib/crypto";
import { getKeyedLock, getUtrCache } from "@/lib/lock";
import { createStall, listGames, type GameInput } from "@/services/stalls";
import type { GameDTO } from "@/lib/types";

export const TEST_SECRET = "pgw_live_test_secret_001122334455";

export interface TestContext {
  appDb: AppDb;
  stall: StallRow;
  owner: { id: string; email: string };
  secret: string;
  games: GameDTO[];
  cleanup: () => Promise<void>;
}

export interface MakeTestContextOptions {
  template?: "carnival" | "blank";
  secret?: string;
}

/** Fresh in-memory DB + owner + stall, with process-wide caches cleared. */
export async function makeTestContext(options: MakeTestContextOptions = {}): Promise<TestContext> {
  getUtrCache().clear();
  getKeyedLock().reset();
  const appDb = await createAppDb(":memory:");
  const now = new Date().toISOString();
  const ownerId = generateId("usr");
  const email = "owner@test.local";
  await appDb.db.insertInto("users").values({ id: ownerId, email, name: "Test Owner", created_at: now }).execute();
  const secret = options.secret ?? TEST_SECRET;
  const { stall } = await createStall(appDb, {
    ownerUserId: ownerId,
    name: "Test Carnival Stall",
    template: options.template ?? "blank",
    webhookSecret: secret,
  });
  const games = await listGames(appDb, stall.id, true);
  return {
    appDb,
    stall,
    owner: { id: ownerId, email },
    secret,
    games,
    cleanup: async () => {
      getUtrCache().clear();
      getKeyedLock().reset();
      await appDb.close();
    },
  };
}

/** Carnival template with known game lookup helpers. */
export async function makeCarnivalContext(): Promise<TestContext & { darts: GameDTO; cards: GameDTO; squad: GameDTO }> {
  const ctx = await makeTestContext({ template: "carnival" });
  const darts = ctx.games.find((g) => g.name === "Darts")!;
  const cards = ctx.games.find((g) => g.name === "Cards")!;
  const squad = ctx.games.find((g) => g.name === "Squad")!;
  return { ...ctx, darts, cards, squad };
}

export function webhookBody(secret: string, title: string, text: string, source = "macrodroid"): string {
  return JSON.stringify({ secret, title, text, source });
}

export function variantByName(game: GameDTO, name: string) {
  const variant = game.variants.find((v) => v.name === name);
  if (!variant) throw new Error(`Variant not found: ${name} in ${game.name}`);
  return variant;
}
