import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import { getKeyedLock, getUtrCache } from "@/lib/lock";
import { createBundleTransaction, createManualTransaction, createPayout, assignTransactionGame, voidTransaction, getDashboard, getSummary } from "@/services/transactions";
import { processUpiWebhook, listWebhookLogs } from "@/services/webhooks";
import { listGames, regenerateStallSecret, getStallBySecret } from "@/services/stalls";
import { makeCarnivalContext, makeTestContext, variantByName, webhookBody, type TestContext } from "./helpers";
import type { GameDTO } from "@/lib/types";

let ctx: TestContext & { darts: GameDTO; cards: GameDTO; squad: GameDTO };

beforeEach(async () => {
  ctx = await makeCarnivalContext();
});

afterEach(async () => {
  await ctx.cleanup();
});

function expectAppError(fn: () => Promise<unknown>, code: string, status?: number) {
  return fn().then(
    () => {
      throw new Error(`Expected AppError ${code} but call resolved`);
    },
    (error) => {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(code);
      if (status !== undefined) expect((error as AppError).status).toBe(status);
    },
  );
}

describe("UPI webhook — auth, malformed payloads, raw logs", () => {
  it("rejects missing / invalid secrets with 401 and logs REJECTED (stall_id null)", async () => {
    const missing = await processUpiWebhook(ctx.appDb, { rawBody: webhookBody("", "GPay", "Rahul paid you ₹50") });
    expect(missing.status).toBe(401);
    expect(missing.body).toMatchObject({ ok: false, outcome: "REJECTED", error: "UNAUTHORIZED" });

    const bad = await processUpiWebhook(ctx.appDb, { rawBody: webhookBody("wrong-secret", "GPay", "Rahul paid you ₹50") });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe("UNAUTHORIZED");

    const logs = await ctx.appDb.db.selectFrom("raw_webhook_logs").selectAll().execute();
    const rejected = logs.filter((l) => l.outcome === "REJECTED" && l.reason === "UNAUTHORIZED");
    expect(rejected).toHaveLength(2);
    expect(rejected.every((l) => l.stall_id === null)).toBe(true);
    // Nothing was written to the ledger.
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(0);
  });

  it("returns INVALID_JSON for malformed JSON and logs REJECTED", async () => {
    const res = await processUpiWebhook(ctx.appDb, { rawBody: "{not json", headerSecret: ctx.secret });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ ok: false, outcome: "REJECTED", error: "INVALID_JSON" });
    const log = await ctx.appDb.db.selectFrom("raw_webhook_logs").selectAll().executeTakeFirstOrThrow();
    expect(log.outcome).toBe("REJECTED");
    expect(log.reason).toBe("INVALID_JSON");
    expect(log.stall_id).toBe(ctx.stall.id);
    expect(log.raw_text).toBe("{not json");
  });

  it("accepts the secret via x-webhook-secret header when body omits it", async () => {
    const res = await processUpiWebhook(ctx.appDb, {
      rawBody: JSON.stringify({ title: "Google Pay", text: "Rahul paid you ₹50" }),
      headerSecret: ctx.secret,
    });
    expect(res.status).toBe(201);
  });

  it("accepts a valid alert, stores UPI_AUTO Unassigned, links the raw log", async () => {
    const res = await processUpiWebhook(ctx.appDb, {
      rawBody: webhookBody(ctx.secret, "Google Pay", "Rahul Sharma paid you ₹50 · UPI Ref No 001234567890"),
      now: new Date("2026-12-20T10:00:00.000Z"),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ok: true, outcome: "ACCEPTED", reason: "ACCEPTED" });
    const tx = res.body.transaction as Record<string, unknown>;
    expect(tx).toMatchObject({
      type: "SALE",
      mode: "UPI_AUTO",
      gameName: "Unassigned",
      amount: 50,
      payer: "Rahul Sharma",
      utr: "001234567890",
      status: "ACTIVE",
      fingerprint: "UTR:001234567890",
    });
    const row = await ctx.appDb.db.selectFrom("transactions").selectAll().executeTakeFirstOrThrow();
    expect(String(row.amount)).toBe("50");
    expect(row.utr).toBe("001234567890");
    expect(typeof row.utr).toBe("string");
    const logs = await listWebhookLogs(ctx.appDb, ctx.stall.id);
    expect(logs.logs[0]).toMatchObject({ outcome: "ACCEPTED", reason: "ACCEPTED", txId: tx.txId, parsedUtr: "001234567890", parsedAmount: 50 });
    expect(row.raw_log_id).toBe(logs.logs[0].id);
    expect(row.game_name).toBe("Unassigned");
  });

  it("ignores debit / promo alerts with precise reasons and logs IGNORED", async () => {
    const debit = await processUpiWebhook(ctx.appDb, {
      rawBody: webhookBody(ctx.secret, "HDFC Bank", "Rs.500.00 debited from a/c XX4321 to VPA rahul@okaxis. Avl Bal: Rs 12,450.75"),
    });
    expect(debit.status).toBe(200);
    expect(debit.body).toMatchObject({ ok: true, outcome: "IGNORED", reason: "IS_DEBIT" });

    const promo = await processUpiWebhook(ctx.appDb, {
      rawBody: webhookBody(ctx.secret, "Paytm", "Flat ₹50 cashback credited to your account. Scratch card unlocked!"),
    });
    expect(promo.body).toMatchObject({ outcome: "IGNORED", reason: "IS_PROMO_OR_REWARD" });

    const logs = await listWebhookLogs(ctx.appDb, ctx.stall.id);
    expect(logs.stats.ignored).toBe(2);
    expect(logs.logs.map((l) => l.reason).sort()).toEqual(["IS_DEBIT", "IS_PROMO_OR_REWARD"]);
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(0);
  });
});

describe("UPI deduplication", () => {
  it("blocks the same UTR via cache and, after cache clear, via durable DB check", async () => {
    const body = webhookBody(ctx.secret, "HDFC Bank", "Rs.500.00 credited from NEHA PATEL. UPI Ref No 001234567890. Avl Bal: Rs 12,450.75");
    const first = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(first.status).toBe(201);
    expect(getUtrCache().has(ctx.stall.id, "001234567890")).toBe(true);

    const viaCache = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(viaCache.status).toBe(200);
    expect(viaCache.body).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_UTR", duplicateOf: first.body.txId });

    getUtrCache().clear();
    const viaDb = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(viaDb.status).toBe(200);
    expect(viaDb.body).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_UTR", duplicateOf: first.body.txId });

    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(1);
    const logs = await listWebhookLogs(ctx.appDb, ctx.stall.id);
    expect(logs.stats).toMatchObject({ accepted: 1, duplicate: 2 });
  });

  it("allows re-entry of a UTR after the earlier row is VOIDED", async () => {
    const body = webhookBody(ctx.secret, "PhonePe", "Priya paid you ₹120 · UPI Ref No 556677889900");
    const first = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(first.status).toBe(201);
    const txId = first.body.txId as string;

    await voidTransaction(ctx.appDb, ctx.stall, txId, { reason: "Entered by mistake" }, "tester");
    expect(getUtrCache().has(ctx.stall.id, "556677889900")).toBe(false);

    const second = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(second.status).toBe(201);
    expect(second.body.txId).not.toBe(txId);
    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().orderBy("created_at", "asc").execute();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.status).sort()).toEqual(["ACTIVE", "VOIDED"]);
  });

  it("blocks identical no-UTR alerts within 90s, allows a different payer and allows after 90s", async () => {
    const t0 = new Date("2026-12-20T10:00:00.000Z");
    const at = (sec: number) => new Date(t0.getTime() + sec * 1000);
    const rahul = webhookBody(ctx.secret, "Google Pay", "Rahul paid you ₹50");
    const amit = webhookBody(ctx.secret, "Google Pay", "Amit paid you ₹50");

    const first = await processUpiWebhook(ctx.appDb, { rawBody: rahul, now: at(0) });
    expect(first.status).toBe(201);
    expect(first.body.transaction).toMatchObject({ fingerprint: expect.stringMatching(/^FP:[a-f0-9]{64}$/) });

    const dup30 = await processUpiWebhook(ctx.appDb, { rawBody: rahul, now: at(30) });
    expect(dup30.status).toBe(200);
    expect(dup30.body).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_FINGERPRINT", duplicateOf: first.body.txId });

    // Same amount, different payer = different normalized text → allowed immediately.
    const otherPayer = await processUpiWebhook(ctx.appDb, { rawBody: amit, now: at(31) });
    expect(otherPayer.status).toBe(201);

    // At +91s the original Rahul alert is outside the 90s window and allowed again.
    const afterWindow = await processUpiWebhook(ctx.appDb, { rawBody: rahul, now: at(91) });
    expect(afterWindow.status).toBe(201);
    expect(afterWindow.body.txId).not.toBe(first.body.txId);

    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(3);
  });

  it("handles simultaneous identical webhooks without race or duplicate rows", async () => {
    const body = webhookBody(ctx.secret, "PhonePe", "Priya paid you ₹120 · UPI Ref No 998877665544");
    const results = await Promise.all([
      processUpiWebhook(ctx.appDb, { rawBody: body }),
      processUpiWebhook(ctx.appDb, { rawBody: body }),
      processUpiWebhook(ctx.appDb, { rawBody: body }),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200 && r.body.outcome === "DUPLICATE")).toHaveLength(2);
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);
  });

  it("returns retryable 409 BUSY when the lock is contended, logs ERROR, and accepts on retry", async () => {
    const utr = "112233445566";
    const body = webhookBody(ctx.secret, "Paytm", `Amit Verma paid you ₹200 · UPI Ref No ${utr}`);
    const lockKey = `${ctx.stall.id}:utr:${utr}`;
    const release = await getKeyedLock().acquire(lockKey, 1000);
    const previousTimeout = process.env.WEBHOOK_LOCK_TIMEOUT_MS;
    process.env.WEBHOOK_LOCK_TIMEOUT_MS = "25";
    try {
      const busy = await processUpiWebhook(ctx.appDb, { rawBody: body });
      expect(busy.status).toBe(409);
      expect(busy.body).toMatchObject({ ok: false, outcome: "ERROR", error: "BUSY", retryable: true });
      expect(busy.headers?.["Retry-After"]).toBe("1");
    } finally {
      release();
      if (previousTimeout === undefined) delete process.env.WEBHOOK_LOCK_TIMEOUT_MS;
      else process.env.WEBHOOK_LOCK_TIMEOUT_MS = previousTimeout;
    }
    const logs = await listWebhookLogs(ctx.appDb, ctx.stall.id);
    expect(logs.logs[0]).toMatchObject({ outcome: "ERROR", reason: "BUSY" });
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(0);

    const retry = await processUpiWebhook(ctx.appDb, { rawBody: body });
    expect(retry.status).toBe(201);
  });
});

describe("Manual sales, payouts, bundles & idempotency", () => {
  it("rejects negative string amounts and zero/out-of-range", async () => {
    await expectAppError(
      () =>
        createManualTransaction(ctx.appDb, ctx.stall, {
          body: { gameId: ctx.darts.id, mode: "CASH", amount: "-50", clientRequestId: "neg-1" },
          actor: "tester",
        }),
      "NEGATIVE_AMOUNT",
      400,
    );
    await expectAppError(
      () =>
        createManualTransaction(ctx.appDb, ctx.stall, {
          body: { gameId: ctx.darts.id, mode: "CASH", amount: 0, clientRequestId: "zero-1" },
          actor: "tester",
        }),
      "AMOUNT_OUT_OF_RANGE",
      400,
    );
    await expectAppError(
      () =>
        createManualTransaction(ctx.appDb, ctx.stall, {
          body: { gameId: ctx.darts.id, mode: "CASH", amount: 50 },
          actor: "tester",
        }),
      "CLIENT_REQUEST_ID_REQUIRED",
      400,
    );
    const ok = await createManualTransaction(ctx.appDb, ctx.stall, {
      body: { gameId: ctx.darts.id, mode: "CASH", amount: 50, clientRequestId: "valid-1" },
      actor: "tester",
    });
    expect(ok.idempotent).toBe(false);
    expect(ok.transaction.amount).toBe(50);
  });

  it("enforces idempotency (double-tap) on add_sale with same payload, and conflicts on changed payload", async () => {
    const body = { gameId: ctx.darts.id, mode: "CASH", amount: 100, payer: "Aarav", clientRequestId: "sale-idem-1" };
    const first = await createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" });
    const second = await createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" });
    expect(first.idempotent).toBe(false);
    expect(second.idempotent).toBe(true);
    expect(second.transaction.txId).toBe(first.transaction.txId);
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);

    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { ...body, amount: 150 }, actor: "tester" }),
      "IDEMPOTENCY_CONFLICT",
      409,
    );
  });

  it("enforces idempotency on add_payout", async () => {
    const body = { gameId: ctx.darts.id, amount: 120, payer: "Aarav", clientRequestId: "payout-idem-1" };
    const first = await createPayout(ctx.appDb, ctx.stall, { body, actor: "tester" });
    const second = await createPayout(ctx.appDb, ctx.stall, { body, actor: "tester" });
    expect(first.idempotent).toBe(false);
    expect(second.idempotent).toBe(true);
    expect(second.transaction.txId).toBe(first.transaction.txId);
    expect(second.transaction).toMatchObject({ type: "PAYOUT", mode: "CASH", amount: 120, payer: "Aarav" });
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);

    await expectAppError(() => createPayout(ctx.appDb, ctx.stall, { body: { ...body, amount: 180 }, actor: "tester" }), "IDEMPOTENCY_CONFLICT", 409);
    const summary = await getSummary(ctx.appDb, ctx.stall.id);
    expect(summary.totalPayouts).toBe(120);
    expect(summary.totalPaidSales).toBe(0);
  });

  it("registers concurrent double-taps only once", async () => {
    const body = { gameId: ctx.darts.id, mode: "CASH", amount: 50, clientRequestId: "race-sale-1" };
    const results = await Promise.all([
      createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" }),
      createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" }),
      createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" }),
    ]);
    expect(new Set(results.map((r) => r.transaction.txId)).size).toBe(1);
    expect(results.filter((r) => !r.idempotent)).toHaveLength(1);
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);
  });

  it("creates Squad ×3 as 3 separate ₹40 SALE rows atomically and is idempotent", async () => {
    const body = { gameId: ctx.squad.id, mode: "CASH", payer: "Team Comet", clientRequestId: "squad-tap-1" };
    const first = await createBundleTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" });
    expect(first.idempotent).toBe(false);
    expect(first.total).toBe(120);
    expect(first.transactions).toHaveLength(3);
    for (const [i, tx] of first.transactions.entries()) {
      expect(tx).toMatchObject({ type: "SALE", mode: "CASH", gameName: "Squad", amount: 40, status: "ACTIVE" });
      expect(tx.clientRequestId).toBe(`squad-tap-1:${i + 1}`);
      expect(tx.txId).toMatch(/^PG-CASH-/);
    }
    expect(new Set(first.transactions.map((t) => t.txId)).size).toBe(3);

    const replay = await createBundleTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" });
    expect(replay.idempotent).toBe(true);
    expect(replay.transactions.map((t) => t.txId)).toEqual(first.transactions.map((t) => t.txId));

    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(3);
    const summary = await getSummary(ctx.appDb, ctx.stall.id);
    expect(summary).toMatchObject({ totalPaidSales: 3, totalRevenue: 120, cashRevenue: 120 });
    expect(summary.byGame.Squad).toEqual({ sales: 3, revenue: 120, payouts: 0 });
  });

  it("handles concurrent bundle double-taps atomically", async () => {
    const body = { gameId: ctx.squad.id, mode: "UPI_MANUAL", clientRequestId: "squad-race-1" };
    const results = await Promise.all([
      createBundleTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" }),
      createBundleTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" }),
    ]);
    expect(results.filter((r) => !r.idempotent)).toHaveLength(1);
    expect(results[0].transactions.map((t) => t.txId).sort()).toEqual(results[1].transactions.map((t) => t.txId).sort());
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(3);
  });

  it("blocks direct single-sale on Squad; free coupons are ₹0 and excluded from paid count", async () => {
    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.squad.id, mode: "CASH", amount: 40, clientRequestId: "squad-single" }, actor: "tester" }),
      "USE_BUNDLE_ENDPOINT",
      400,
    );
    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.squad.id, isFree: true, clientRequestId: "squad-free" }, actor: "tester" }),
      "FREE_PLAY_NOT_ALLOWED",
      400,
    );

    const free = await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, isFree: true, clientRequestId: "free-1" }, actor: "tester" });
    expect(free.transaction).toMatchObject({ type: "FREE_COUPON", mode: "FREE", amount: 0, gameName: "Darts" });
    const freeReplay = await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, isFree: true, clientRequestId: "free-1" }, actor: "tester" });
    expect(freeReplay.idempotent).toBe(true);

    const summary = await getSummary(ctx.appDb, ctx.stall.id);
    expect(summary).toMatchObject({ totalPaidSales: 0, freePlaysCount: 1, totalRevenue: 0, netProfit: 0 });
  });

  it("enforces Cards fixed Exact Card stake and game/option ranges", async () => {
    const exact = variantByName(ctx.cards, "Both / Exact Card");
    const suit = variantByName(ctx.cards, "Type / Suit");
    const ok = await createManualTransaction(ctx.appDb, ctx.stall, {
      body: { gameId: ctx.cards.id, variantId: exact.id, mode: "CASH", amount: 120, clientRequestId: "exact-ok" },
      actor: "tester",
    });
    expect(ok.transaction).toMatchObject({ amount: 120, variantName: "Both / Exact Card", gameName: "Cards" });

    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.cards.id, variantId: exact.id, mode: "CASH", amount: 100, clientRequestId: "exact-bad" }, actor: "tester" }),
      "AMOUNT_OUT_OF_RANGE",
      400,
    );
    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.cards.id, variantId: suit.id, mode: "CASH", amount: 500, clientRequestId: "suit-bad" }, actor: "tester" }),
      "AMOUNT_OUT_OF_RANGE",
      400,
    );
    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, variantId: suit.id, mode: "CASH", amount: 50, clientRequestId: "cross-variant" }, actor: "tester" }),
      "INVALID_VARIANT",
      400,
    );
  });

  it("rejects duplicate active manual UTR but allows it after void", async () => {
    const body = { gameId: ctx.darts.id, mode: "UPI_MANUAL", amount: 100, utr: "001122334455", clientRequestId: "utr-m1" };
    const first = await createManualTransaction(ctx.appDb, ctx.stall, { body, actor: "tester" });
    expect(first.transaction.utr).toBe("001122334455");
    await expectAppError(
      () => createManualTransaction(ctx.appDb, ctx.stall, { body: { ...body, clientRequestId: "utr-m2" }, actor: "tester" }),
      "DUPLICATE_UTR",
      409,
    );
    await voidTransaction(ctx.appDb, ctx.stall, first.transaction.txId, { reason: "Wrong entry" }, "tester");
    const reentry = await createManualTransaction(ctx.appDb, ctx.stall, { body: { ...body, clientRequestId: "utr-m3" }, actor: "tester" });
    expect(reentry.idempotent).toBe(false);
    expect(reentry.transaction.utr).toBe("001122334455");
  });

  it("voids idempotently with an audit event and never hard-deletes", async () => {
    const sale = await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 100, clientRequestId: "void-me" }, actor: "tester" });
    const v1 = await voidTransaction(ctx.appDb, ctx.stall, sale.transaction.txId, { reason: "Double entry" }, "cashier@stall");
    expect(v1.alreadyVoided).toBe(false);
    expect(v1.transaction).toMatchObject({ status: "VOIDED", voidReason: "Double entry" });
    const v2 = await voidTransaction(ctx.appDb, ctx.stall, sale.transaction.txId, { reason: "Changed reason" }, "other");
    expect(v2.alreadyVoided).toBe(true);
    expect(v2.transaction.voidReason).toBe("Double entry");
    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(1);
    const audit = await ctx.appDb.db.selectFrom("audit_events").selectAll().execute();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "TX_VOIDED", tx_id: sale.transaction.txId });
    const summary = await getSummary(ctx.appDb, ctx.stall.id);
    expect(summary).toMatchObject({ totalPaidSales: 0, totalRevenue: 0, voidedCount: 1 });
  });
});

describe("Assign game + end-to-end summary math", () => {
  it("assigns Unassigned UPI to a game, logs audit, and rejects voided/non-sale rows", async () => {
    const upi = await processUpiWebhook(ctx.appDb, { rawBody: webhookBody(ctx.secret, "Google Pay", "Rahul paid you ₹50 · UPI Ref No 001100110011") });
    const txId = upi.body.txId as string;
    const assigned = await assignTransactionGame(ctx.appDb, ctx.stall, txId, { gameName: "Darts" }, "owner@test");
    expect(assigned).toMatchObject({ txId, gameId: ctx.darts.id, gameName: "Darts", mode: "UPI_AUTO" });
    const audit = await ctx.appDb.db.selectFrom("audit_events").selectAll().execute();
    expect(audit[0]).toMatchObject({ tx_id: txId, action: "GAME_ASSIGNED" });

    await voidTransaction(ctx.appDb, ctx.stall, txId, { reason: "test void" }, "owner@test");
    await expectAppError(() => assignTransactionGame(ctx.appDb, ctx.stall, txId, { gameName: "Cards" }, "owner@test"), "TX_VOIDED", 409);

    const payout = await createPayout(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, amount: 60, clientRequestId: "p-assign" }, actor: "tester" });
    await expectAppError(() => assignTransactionGame(ctx.appDb, ctx.stall, payout.transaction.txId, { gameName: "Cards" }, "owner@test"), "NOT_ASSIGNABLE", 400);
    await expectAppError(() => assignTransactionGame(ctx.appDb, ctx.stall, "PG-NOPE", { gameName: "Cards" }, "owner@test"), "TRANSACTION_NOT_FOUND", 404);
  });

  it("computes exact totals over mixed Cash, UPI_AUTO, UPI_MANUAL, FREE_COUPON, PAYOUT and VOIDED rows", async () => {
    const actor = "tester";
    // Cash: Darts 100, Darts 50
    await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 100, clientRequestId: "mix-1" }, actor });
    await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 50, clientRequestId: "mix-2" }, actor });
    // UPI auto: 150 unassigned, 120 → Cards
    const auto1 = await processUpiWebhook(ctx.appDb, { rawBody: webhookBody(ctx.secret, "Paytm", "Vikram paid you ₹150 · UPI Ref No 700000000001"), now: new Date("2026-12-20T10:00:00Z") });
    const auto2 = await processUpiWebhook(ctx.appDb, { rawBody: webhookBody(ctx.secret, "PhonePe", "Priya paid you ₹120 · UPI Ref No 700000000002"), now: new Date("2026-12-20T10:01:00Z") });
    await assignTransactionGame(ctx.appDb, ctx.stall, auto2.body.txId as string, { gameId: ctx.cards.id }, actor);
    // UPI manual: Cards 100.50
    await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.cards.id, mode: "UPI_MANUAL", amount: "100.50", utr: "008800009999", clientRequestId: "mix-3" }, actor });
    // Squad bundle: 3 × 40 cash
    await createBundleTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.squad.id, mode: "CASH", clientRequestId: "mix-squad" }, actor });
    // Free coupon
    await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, isFree: true, clientRequestId: "mix-free" }, actor });
    // Payouts: 120 Darts, 300 Cards
    await createPayout(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, amount: 120, clientRequestId: "mix-p1" }, actor });
    await createPayout(ctx.appDb, ctx.stall, { body: { gameId: ctx.cards.id, amount: 300, clientRequestId: "mix-p2" }, actor });
    // Voided row — must exist in the audit trail but be excluded from every total.
    const toVoid = await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 200, clientRequestId: "mix-void" }, actor });
    await voidTransaction(ctx.appDb, ctx.stall, toVoid.transaction.txId, { reason: "Duplicate entry" }, actor);

    const summary = await getSummary(ctx.appDb, ctx.stall.id);
    expect(summary).toEqual({
      totalPaidSales: 8,
      freePlaysCount: 1,
      totalRevenue: 640.5,
      cashRevenue: 270,
      upiAutoRevenue: 270,
      upiManualRevenue: 100.5,
      upiRevenue: 370.5,
      totalPayouts: 420,
      netProfit: 220.5,
      voidedCount: 1,
      byGame: {
        Darts: { sales: 2, revenue: 150, payouts: 120 },
        Cards: { sales: 2, revenue: 220.5, payouts: 300 },
        Squad: { sales: 3, revenue: 120, payouts: 0 },
        Unassigned: { sales: 1, revenue: 150, payouts: 0 },
      },
    });

    const dashboard = await getDashboard(ctx.appDb, ctx.stall);
    expect(dashboard.summary).toEqual(summary);
    expect(dashboard.transactions).toHaveLength(11); // voided hidden by default
    expect(dashboard.transactions.every((t) => t.status === "ACTIVE")).toBe(true);

    const withVoided = await getDashboard(ctx.appDb, ctx.stall, { includeVoided: true });
    expect(withVoided.transactions).toHaveLength(12);
    expect(withVoided.transactions.find((t) => t.txId === toVoid.transaction.txId)).toMatchObject({
      status: "VOIDED",
      voidReason: "Duplicate entry",
    });
    // Summary is unchanged by the feed's includeVoided flag.
    expect(withVoided.summary).toEqual(summary);

    const payoutsOnly = await getDashboard(ctx.appDb, ctx.stall, { mode: "PAYOUT" });
    expect(payoutsOnly.transactions).toHaveLength(2);
    expect(payoutsOnly.transactions.every((t) => t.type === "PAYOUT")).toBe(true);
    const cashOnly = await getDashboard(ctx.appDb, ctx.stall, { mode: "CASH" });
    expect(cashOnly.transactions).toHaveLength(5); // 2 Darts + 3 Squad; payout is excluded from Cash filter
    const freeOnly = await getDashboard(ctx.appDb, ctx.stall, { mode: "FREE" });
    expect(freeOnly.transactions).toHaveLength(1);
    const autoOnly = await getDashboard(ctx.appDb, ctx.stall, { mode: "UPI_AUTO" });
    expect(autoOnly.transactions).toHaveLength(2);
    const manualOnly = await getDashboard(ctx.appDb, ctx.stall, { mode: "UPI_MANUAL" });
    expect(manualOnly.transactions).toHaveLength(1);
    // auto1 was never assigned → remains Unassigned
    expect((auto1.body.transaction as { gameName: string }).gameName).toBe("Unassigned");
  });

  it("isolates tenants: a second stall cannot use the first stall's games or read its data", async () => {
    const second = await makeTestContext({ template: "carnival", secret: "pgw_live_second_stall_secret_9988" });
    try {
      await expectAppError(
        () => createManualTransaction(second.appDb, second.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 100, clientRequestId: "cross-tenant-1" }, actor: "tester" }),
        "INVALID_GAME",
        400,
      );
      await createManualTransaction(ctx.appDb, ctx.stall, { body: { gameId: ctx.darts.id, mode: "CASH", amount: 50, clientRequestId: "tenant-a-1" }, actor: "tester" });
      const secondSummary = await getSummary(second.appDb, second.stall.id);
      expect(secondSummary.totalPaidSales).toBe(0);
      const dashA = await getDashboard(ctx.appDb, ctx.stall);
      expect(dashA.transactions).toHaveLength(1);
    } finally {
      await second.cleanup();
    }
  });

  it("regenerating the webhook secret immediately invalidates the old key", async () => {
    const fresh = await makeTestContext({ template: "blank" });
    try {
      const oldSecret = fresh.secret;
      expect(await getStallBySecret(fresh.appDb, oldSecret)).not.toBeNull();
      const newSecret = await regenerateStallSecret(fresh.appDb, fresh.stall);
      expect(newSecret).not.toBe(oldSecret);
      expect(await getStallBySecret(fresh.appDb, oldSecret)).toBeNull();
      expect(await getStallBySecret(fresh.appDb, newSecret)).not.toBeNull();

      const rejected = await processUpiWebhook(fresh.appDb, { rawBody: webhookBody(oldSecret, "GPay", "Rahul paid you ₹50") });
      expect(rejected.status).toBe(401);
      const accepted = await processUpiWebhook(fresh.appDb, { rawBody: webhookBody(newSecret, "GPay", "Rahul paid you ₹50") });
      expect(accepted.status).toBe(201);
    } finally {
      await fresh.cleanup();
    }
  });
});
