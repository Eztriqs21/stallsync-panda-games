import type { AppDb } from "./index";
import { env } from "@/lib/env";
import { generateId } from "@/lib/crypto";
import { createManualTransaction, createBundleTransaction, createPayout, assignTransactionGame, voidTransaction } from "@/services/transactions";
import { processUpiWebhook } from "@/services/webhooks";
import { createStall, getStallById, type StarterTemplate } from "@/services/stalls";

export const DEMO_STALL_NAME = "Panda Games — Kaleidoscope Winter Carnival";
export const DEMO_STALL_SLUG = "panda-games-kaleidoscope-winter-carnival";
export const DEMO_OWNER_NAME = "Panda Games HQ";

/**
 * Optional sample ledger for the demo stall so every screen is alive on first launch.
 * It is produced through the real service layer (parser, dedup, bundle, void), so the
 * seed data is itself an end-to-end audit trail. Disable with SEED_DEMO_TRANSACTIONS=false.
 */
export async function seedDemoTransactions(appDb: AppDb, stallId: string, secret: string, now = new Date()): Promise<void> {
  const existing = await appDb.db.selectFrom("transactions").select("tx_id").where("stall_id", "=", stallId).limit(1).executeTakeFirst();
  if (existing) return;
  const stall = (await getStallById(appDb, stallId))!;
  const games = await appDb.db.selectFrom("games").selectAll().where("stall_id", "=", stallId).execute();
  const darts = games.find((g) => g.name === "Darts")!;
  const cards = games.find((g) => g.name === "Cards")!;
  const squad = games.find((g) => g.name === "Squad")!;
  const variants = await appDb.db.selectFrom("game_variants").selectAll().where("stall_id", "=", stallId).execute();
  const cardVariant = (name: string) => variants.find((v) => v.game_id === cards.id && v.name === name)!;
  const dartsRule = (name: string) => variants.find((v) => v.game_id === darts.id && v.name === name)!;

  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
  const actor = "seed:panda-games";
  let key = 0;
  const reqId = (label: string) => `seed-${String(++key).padStart(2, "0")}-${label}`;

  // ── Auto-detected UPI payments (MacroDroid webhook path) ─────────────────
  const upi1 = await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({
      secret,
      title: "Google Pay",
      text: "Rahul Sharma paid you ₹50 · UPI Ref No 004455667789",
      source: "macrodroid",
    }),
    now: at(112),
  });
  const tx1 = upi1.body.txId as string | undefined;
  if (tx1) await assignTransactionGame(appDb, stall, tx1, { gameId: darts.id }, actor);

  const upi2 = await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({
      secret,
      title: "PhonePe",
      text: "Priya Nair paid you ₹120 · UPI Ref No 004455667788",
      source: "macrodroid",
    }),
    now: at(104),
  });
  const tx2 = upi2.body.txId as string | undefined;
  if (tx2) await assignTransactionGame(appDb, stall, tx2, { variantName: "Type / Suit", gameId: cards.id }, actor);

  // Deliberately left Unassigned so the inline "Assign game" control is visible in the ledger.
  await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({
      secret,
      title: "Paytm",
      text: "Vikram Singh paid you ₹150 · UPI Ref No 004455667790",
      source: "macrodroid",
    }),
    now: at(96),
  });

  // ── Manual Cash / UPI Manual sales, bundles, free play, payouts ──────────
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 100, payer: "Aarav", note: "Walk-up · 3 darts", clientRequestId: reqId("cash-darts-100"), clientCreatedAt: at(116).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Type / Suit").id, mode: "CASH", amount: 50, payer: "Meera", note: "Type / Suit", clientRequestId: reqId("cash-cards-50"), clientCreatedAt: at(108).toISOString() },
    actor,
  });
  await createBundleTransaction(appDb, stall, {
    body: { gameId: squad.id, mode: "CASH", payer: "Team Comet", note: "Squad · 3 friends × ₹40", clientRequestId: reqId("squad-cash-1"), clientCreatedAt: at(88).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Both / Exact Card").id, mode: "CASH", amount: 120, payer: "Kabir", note: "Exact Card prediction", clientRequestId: reqId("cash-cards-exact"), clientCreatedAt: at(78).toISOString() },
    actor,
  });
  await createPayout(appDb, stall, {
    body: { gameId: darts.id, variantId: dartsRule("Level 1 · 20+ pts").id, amount: 120, payer: "Aarav", note: "₹100 stake · 1.2x payout", clientRequestId: reqId("payout-darts-120"), clientCreatedAt: at(72).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 50, payer: "Ishaan", note: "Quick round", clientRequestId: reqId("cash-darts-50b"), clientCreatedAt: at(66).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Number / Rank").id, mode: "UPI_MANUAL", amount: 100, payer: "Rohit", utr: "005000000001", note: "Number / Rank · UPI screenshot verified", clientRequestId: reqId("upi-manual-cards-100"), clientCreatedAt: at(58).toISOString() },
    actor,
  });
  await createPayout(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Number / Rank").id, amount: 300, payer: "Rohit", note: "₹100 stake · 3x payout", clientRequestId: reqId("payout-cards-300"), clientCreatedAt: at(52).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 200, payer: "Ananya", note: "High-roller round", clientRequestId: reqId("cash-darts-200"), clientCreatedAt: at(46).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, isFree: true, payer: "Loyalty · Sara", note: "4+1 Free Play · 5th visit", clientRequestId: reqId("free-darts"), clientCreatedAt: at(41).toISOString() },
    actor,
  });
  await createBundleTransaction(appDb, stall, {
    body: { gameId: squad.id, mode: "UPI_MANUAL", payer: "Team Nova", note: "Squad · paid ₹120 via UPI", clientRequestId: reqId("squad-upi-2"), clientCreatedAt: at(33).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Type / Suit").id, mode: "CASH", amount: 150, payer: "Diya", clientRequestId: reqId("cash-cards-150"), clientCreatedAt: at(26).toISOString() },
    actor,
  });
  await createPayout(appDb, stall, {
    body: { gameId: squad.id, variantId: variants.find((v) => v.game_id === squad.id)?.id, amount: 180, payer: "Team Comet", note: "Combined 120+ pts · ₹60 × 3", clientRequestId: reqId("payout-squad-180"), clientCreatedAt: at(21).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 50, payer: "Kabir", clientRequestId: reqId("cash-darts-50c"), clientCreatedAt: at(15).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "UPI_MANUAL", amount: 100, payer: "Nisha", utr: "005000000002", note: "UPI Manual · verified", clientRequestId: reqId("upi-manual-darts-100"), clientCreatedAt: at(10).toISOString() },
    actor,
  });
  const voidMe = await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 100, payer: "Aarav", note: "Keyed twice at peak rush", clientRequestId: reqId("cash-darts-voided"), clientCreatedAt: at(8).toISOString() },
    actor,
  });
  await voidTransaction(appDb, stall, voidMe.transaction.txId, { reason: "Duplicate entry — cashier phone froze and re-submitted" }, actor);
  await createManualTransaction(appDb, stall, {
    body: { gameId: cards.id, variantId: cardVariant("Type / Suit").id, mode: "CASH", amount: 200, payer: "Riya", clientRequestId: reqId("cash-cards-200"), clientCreatedAt: at(5).toISOString() },
    actor,
  });
  await createManualTransaction(appDb, stall, {
    body: { gameId: darts.id, mode: "CASH", amount: 100, payer: "Arjun", note: "Walk-up · 3 darts", clientRequestId: reqId("cash-darts-100b"), clientCreatedAt: at(2).toISOString() },
    actor,
  });

  // ── A few raw logs showing duplicate & rejection handling ───────────────
  await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({ secret, title: "PhonePe", text: "Priya Nair paid you ₹120 · UPI Ref No 004455667788", source: "macrodroid" }),
    now: at(1),
  });
  await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({ secret, title: "HDFC Bank", text: "Rs.500.00 debited from a/c XX4321 on 20-12-26 to VPA rahul@okaxis. Avl Bal: Rs 12,450.75", source: "macrodroid" }),
    now: at(7),
  });
  await processUpiWebhook(appDb, {
    rawBody: JSON.stringify({ secret, title: "Paytm", text: "Flat ₹50 cashback unlocked! Scratch card inside your Paytm app. Offer valid today.", source: "macrodroid" }),
    now: at(14),
  });
}

export async function ensureSeeded(appDb: AppDb): Promise<void> {
  const cfg = env();
  const ownerEmail = cfg.seedOwnerEmail.trim().toLowerCase();

  let stall = await appDb.db.selectFrom("stalls").selectAll().where("slug", "=", DEMO_STALL_SLUG).executeTakeFirst();
  if (!stall) {
    let user = await appDb.db.selectFrom("users").selectAll().where("email", "=", ownerEmail).executeTakeFirst();
    const now = new Date().toISOString();
    if (!user) {
      const userId = generateId("usr");
      await appDb.db
        .insertInto("users")
        .values({ id: userId, email: ownerEmail, name: DEMO_OWNER_NAME, created_at: now })
        .execute();
      user = (await appDb.db.selectFrom("users").selectAll().where("id", "=", userId).executeTakeFirst())!;
    }
    const existingStall = await appDb.db.selectFrom("stalls").selectAll().where("owner_user_id", "=", user.id).orderBy("created_at", "asc").executeTakeFirst();
    if (existingStall) {
      stall = existingStall;
    } else {
      const created = await createStall(appDb, {
        ownerUserId: user.id,
        name: DEMO_STALL_NAME,
        template: "carnival",
        currency: "INR",
        webhookSecret: cfg.seedWebhookSecret,
      });
      stall = created.stall;
    }
  }

  if (cfg.seedDemoTransactions) {
    await seedDemoTransactions(appDb, stall.id, cfg.seedWebhookSecret);
  }
}

/** Create an empty starter config-only stall for a newly signed-up user. */
export async function provisionStallForUser(appDb: AppDb, ownerUserId: string, name: string, template: StarterTemplate) {
  return createStall(appDb, { ownerUserId, name, template, currency: "INR" });
}
