import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getAppDb, type AppDb } from "@/lib/db";
import { generateId } from "@/lib/crypto";
import { getKeyedLock, getUtrCache } from "@/lib/lock";
import type { GameDTO, VariantDTO } from "@/lib/types";
import { createSession } from "@/services/auth";
import { createStall, listGames } from "@/services/stalls";

import { GET as healthGet } from "../app/api/health/route";
import { POST as webhookPost } from "../app/api/webhooks/upi/route";
import { POST as txPost } from "../app/api/transactions/route";
import { POST as bundlePost } from "../app/api/transactions/bundle/route";
import { POST as payoutsPost } from "../app/api/payouts/route";
import { PATCH as assignGamePatch } from "../app/api/transactions/[txId]/assign-game/route";
import { POST as voidPost } from "../app/api/transactions/[txId]/void/route";
import { GET as dashboardGet } from "../app/api/dashboard/route";
import { GET as csvGet } from "../app/api/export/csv/route";
import { GET as logsGet } from "../app/api/logs/route";
import { GET as setupGet, POST as setupPost } from "../app/api/setup/route";
import { PATCH as stallPatch } from "../app/api/stall/route";
import { GET as gamesGet, POST as gamesPost } from "../app/api/games/route";
import { PATCH as gamePatch } from "../app/api/games/[id]/route";
import { POST as demoPost } from "../app/api/auth/demo/route";
import { POST as logoutPost } from "../app/api/auth/logout/route";
import { GET as sessionGet } from "../app/api/auth/session/route";
import { POST as magicLinkPost } from "../app/api/auth/magic-link/route";
import { GET as verifyGet } from "../app/api/auth/verify/route";
import { POST as stallsPost } from "../app/api/stalls/route";

/* ── Test environment ────────────────────────────────────────────────────── */

const OWNER_EMAIL = "owner@pandagames.demo";
const SECRET = "pgw_live_routes_secret_001122334455";
const TENANT_B_SECRET = "pgw_live_tenant_b_secret_00112233";
const APP = "http://stallsync.test";
const REQ_ORIGIN = "http://localhost:3000";

process.env.DATABASE_URL = ":memory:";
process.env.SEED_DEMO_TRANSACTIONS = "false";
process.env.SEED_WEBHOOK_SECRET = SECRET;
process.env.SEED_OWNER_EMAIL = OWNER_EMAIL;
process.env.APP_URL = APP;
process.env.ALLOW_DEMO_LOGIN = "true";
delete process.env.RESEND_API_KEY;

interface RouteCtx {
  appDb: AppDb;
  ownerUserId: string;
  stallId: string;
  secret: string;
  cookie: string;
  darts: GameDTO;
  cards: GameDTO;
  squad: GameDTO;
  variant: (gameName: "Darts" | "Cards" | "Squad", variantName: string) => VariantDTO;
}

let ctx: RouteCtx;
let seq = 0;

function rid(prefix = "req"): string {
  seq += 1;
  return `${prefix}-${seq}`;
}

async function closeDb(): Promise<void> {
  const g = globalThis as typeof globalThis & { __stallsyncDb?: Promise<AppDb>; __stallsyncDbUrl?: string };
  const existing = g.__stallsyncDb;
  g.__stallsyncDb = undefined;
  g.__stallsyncDbUrl = undefined;
  getKeyedLock().reset();
  getUtrCache().clear();
  if (existing) {
    try {
      await (await existing).close();
    } catch {
      // already closed
    }
  }
}

/** Fresh migrated + seeded (config only) DB behind the real getAppDb() singleton. */
async function freshCtx(): Promise<RouteCtx> {
  await closeDb();
  const appDb = await getAppDb();
  const owner = await appDb.db.selectFrom("users").selectAll().where("email", "=", OWNER_EMAIL).executeTakeFirstOrThrow();
  const stall = await appDb.db
    .selectFrom("stalls")
    .selectAll()
    .where("owner_user_id", "=", owner.id)
    .orderBy("created_at", "asc")
    .executeTakeFirstOrThrow();
  const session = await createSession(appDb, owner.id, stall.id);
  const games = await listGames(appDb, stall.id, true);
  const darts = games.find((g) => g.name === "Darts")!;
  const cards = games.find((g) => g.name === "Cards")!;
  const squad = games.find((g) => g.name === "Squad")!;
  return {
    appDb,
    ownerUserId: owner.id,
    stallId: stall.id,
    secret: SECRET,
    cookie: `stallsync_session=${session.token}`,
    darts,
    cards,
    squad,
    variant: (gameName, variantName) => {
      const game = games.find((g) => g.name === gameName)!;
      const variant = game.variants.find((v) => v.name === variantName);
      if (!variant) throw new Error(`Unknown variant ${gameName} / ${variantName}`);
      return variant;
    },
  };
}

beforeEach(async () => {
  ctx = await freshCtx();
});

afterAll(async () => {
  await closeDb();
});

/* ── Request helpers ─────────────────────────────────────────────────────── */

interface ReqOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  cookie?: string | null;
}

function req(path: string, options: ReqOptions = {}): NextRequest {
  const headers = new Headers(options.headers);
  if (options.cookie) headers.set("cookie", options.cookie);
  let body: string | undefined;
  if (options.body !== undefined) {
    body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(path, REQ_ORIGIN), { method: options.method ?? "GET", headers, body });
}

function secretHeaders(secret = ctx.secret): Record<string, string> {
  return { "x-webhook-secret": secret };
}

async function json<T = Record<string, any>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

function webhookPayload(text: string, title = "Google Pay", secret = ctx.secret) {
  return { secret, title, text, source: "macrodroid" };
}

function csvLines(csv: string): string[] {
  // Rows never contain raw newlines in this suite; a trailing CRLF leaves one empty tail.
  const parts = csv.split("\r\n");
  if (parts[parts.length - 1] === "") parts.pop();
  return parts;
}

/* ── Health ──────────────────────────────────────────────────────────────── */

describe("GET /api/health", () => {
  it("pings database health, validates supplied secrets and rejects unknown actions", async () => {
    const ping = await healthGet(req("/api/health?action=ping"));
    expect(ping.status).toBe(200);
    expect(ping.headers.get("cache-control")).toBe("no-store");
    expect(await json(ping)).toMatchObject({ ok: true, status: "ok", action: "ping", service: "stallsync", database: "ok", secretValid: null });

    const valid = await json(await healthGet(req(`/api/health?action=ping&secret=${encodeURIComponent(ctx.secret)}`)));
    expect(valid.secretValid).toBe(true);

    const wrong = await json(await healthGet(req("/api/health?action=ping&secret=not-a-real-key")));
    expect(wrong.secretValid).toBe(false);

    const headerKey = await json(await healthGet(req("/api/health?action=ping", { headers: secretHeaders() })));
    expect(headerKey.secretValid).toBe(true);

    const bad = await healthGet(req("/api/health?action=reboot"));
    expect(bad.status).toBe(400);
    expect(await json(bad)).toMatchObject({ ok: false, error: "INVALID_ACTION" });
  });
});

/* ── UPI webhook endpoint ────────────────────────────────────────────────── */

describe("POST /api/webhooks/upi", () => {
  it("accepts a credit alert and returns the created transaction with parsed details", async () => {
    const res = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: webhookPayload("Rahul Sharma paid you ₹50 · UPI Ref No 004455667701"),
      }),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const data = await json(res);
    expect(data).toMatchObject({
      ok: true,
      outcome: "ACCEPTED",
      reason: "ACCEPTED",
      parsed: { amount: 50, utr: "004455667701", payer: "Rahul Sharma", assignedGame: "Unassigned", mode: "UPI_AUTO" },
      transaction: {
        txId: data.txId,
        type: "SALE",
        mode: "UPI_AUTO",
        gameId: null,
        gameName: "Unassigned",
        variantName: null,
        amount: 50,
        payer: "Rahul Sharma",
        utr: "004455667701",
        status: "ACTIVE",
        fingerprint: "UTR:004455667701",
        clientRequestId: null,
      },
    });
    expect(data.txId).toMatch(/^PG-UPI-/);
    expect(data.transaction.rawLogId).toEqual(expect.any(Number));

    // Bank SMS: strips the available-balance noise, keeps payer from body text and preserves the leading zero.
    const bank = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: webhookPayload(
          "Rs.500.00 credited to a/c XX4321 on 20-12-26 by UPI from NEHA PATEL (UPI Ref No 001234567890). Avl Bal: Rs 12,450.75",
          "HDFC Bank",
        ),
      }),
    );
    expect(bank.status).toBe(201);
    const bankData = await json(bank);
    expect(bankData.transaction).toMatchObject({ amount: 500, utr: "001234567890", payer: "NEHA PATEL", mode: "UPI_AUTO" });
    expect(typeof bankData.transaction.utr).toBe("string");

    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.utr).sort()).toEqual(["001234567890", "004455667701"]);
  });

  it("blocks duplicate UTRs and 90-second fingerprint replays without adding rows", async () => {
    const body = webhookPayload("Rahul Sharma paid you ₹50 · UPI Ref No 004455667702");
    const first = await webhookPost(req("/api/webhooks/upi", { method: "POST", body }));
    expect(first.status).toBe(201);
    const firstData = await json(first);

    const dupUtr = await webhookPost(req("/api/webhooks/upi", { method: "POST", body }));
    expect(dupUtr.status).toBe(200);
    expect(await json(dupUtr)).toMatchObject({
      ok: true,
      outcome: "DUPLICATE",
      reason: "DUPLICATE_UTR",
      duplicateOf: firstData.txId,
      parsed: { amount: 50, utr: "004455667702" },
    });

    // Same UTR with different text/amount is still a duplicate payment.
    const dupDifferentText = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Amit Verma paid you ₹90 · UPI Ref No 004455667702") }),
    );
    expect(dupDifferentText.status).toBe(200);
    expect(await json(dupDifferentText)).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_UTR", duplicateOf: firstData.txId });

    // No UTR: identical amount + text inside 90 seconds is deduplicated by fingerprint.
    const noUtr = webhookPayload("Priya Nair paid you ₹75");
    const fp1 = await webhookPost(req("/api/webhooks/upi", { method: "POST", body: noUtr }));
    expect(fp1.status).toBe(201);
    const fp1Data = await json(fp1);
    expect(fp1Data.parsed.utr).toBeNull();
    const fp2 = await webhookPost(req("/api/webhooks/upi", { method: "POST", body: webhookPayload("  Priya   Nair paid you ₹75  ") }));
    expect(fp2.status).toBe(200);
    const fp2Data = await json(fp2);
    expect(fp2Data).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_FINGERPRINT", duplicateOf: fp1Data.txId });

    const rows = await ctx.appDb.db.selectFrom("transactions").selectAll().execute();
    expect(rows).toHaveLength(2);
  });

  it("ignores noise, rejects malformed JSON and refuses wrong or missing secrets", async () => {
    const ignored = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: webhookPayload("Rs.500.00 debited from a/c XX4321 to VPA rahul@okaxis. Avl Bal: Rs 12,450.75", "HDFC Bank"),
      }),
    );
    expect(ignored.status).toBe(200);
    expect(await json(ignored)).toMatchObject({ ok: true, outcome: "IGNORED", reason: "IS_DEBIT", message: expect.any(String) });

    const malformed = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", headers: { ...secretHeaders(), "content-type": "application/json" }, body: "{not-json" }),
    );
    expect(malformed.status).toBe(400);
    expect(await json(malformed)).toMatchObject({ ok: false, outcome: "REJECTED", error: "INVALID_JSON" });

    const wrongSecret = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul paid you ₹50", "GPay", "pgw_live_definitely_wrong_key") }),
    );
    expect(wrongSecret.status).toBe(401);
    expect(await json(wrongSecret)).toMatchObject({ ok: false, outcome: "REJECTED", error: "UNAUTHORIZED" });

    const missingSecret = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: { title: "GPay", text: "Rahul paid you ₹50 · UPI Ref No 004455667703", source: "macrodroid" },
      }),
    );
    expect(missingSecret.status).toBe(401);

    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(0);
    // The rejected malformed call with a valid header key is attached to the stall; unauthenticated ones are not.
    const logs = await ctx.appDb.db.selectFrom("raw_webhook_logs").selectAll().execute();
    expect(logs.filter((l) => l.stall_id === ctx.stallId).map((l) => l.reason).sort()).toEqual(["INVALID_JSON", "IS_DEBIT"]);
    expect(logs.filter((l) => l.stall_id === null)).toHaveLength(2);
  });

  it("accepts the key from x-webhook-secret / Authorization headers and text/plain bodies", async () => {
    const headerKey = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        headers: { ...secretHeaders(), "content-type": "text/plain" },
        body: JSON.stringify({ title: "PhonePe", text: "Priya Nair paid you ₹120 · UPI Ref No 004455667704", source: "macrodroid" }),
      }),
    );
    expect(headerKey.status).toBe(201);
    expect((await json(headerKey)).transaction).toMatchObject({ amount: 120, payer: "Priya Nair", mode: "UPI_AUTO", utr: "004455667704" });

    const bearer = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        headers: { authorization: `Bearer ${ctx.secret}` },
        body: { title: "Paytm", text: "Amit Verma paid you ₹200 · UPI Ref No 004455667705", source: "macrodroid" },
      }),
    );
    expect(bearer.status).toBe(201);
    expect((await json(bearer)).transaction).toMatchObject({ amount: 200, payer: "Amit Verma" });
  });
});

/* ── Manual transactions ─────────────────────────────────────────────────── */

describe("POST /api/transactions", () => {
  it("requires auth + clientRequestId, is idempotent, blocks cross-origin cookies and keeps offline createdAt", async () => {
    const saleTime = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const payload = {
      gameId: ctx.darts.id,
      mode: "CASH",
      amount: 100,
      payer: "Aarav",
      note: "Offline entry",
      clientRequestId: rid("cash"),
      clientCreatedAt: saleTime,
    };

    const anon = await txPost(req("/api/transactions", { method: "POST", body: payload }));
    expect(anon.status).toBe(401);
    expect((await json(anon)).error).toBe("UNAUTHORIZED");

    const noId = await txPost(req("/api/transactions", { method: "POST", cookie: ctx.cookie, body: { ...payload, clientRequestId: undefined } }));
    expect(noId.status).toBe(400);
    expect((await json(noId)).error).toBe("CLIENT_REQUEST_ID_REQUIRED");

    const csrf = await txPost(
      req("/api/transactions", {
        method: "POST",
        cookie: ctx.cookie,
        headers: { origin: "http://evil.example", host: "localhost:3000" },
        body: payload,
      }),
    );
    expect(csrf.status).toBe(403);
    expect((await json(csrf)).error).toBe("BAD_ORIGIN");

    const created = await txPost(req("/api/transactions", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(created.status).toBe(201);
    const first = await json(created);
    expect(first).toMatchObject({
      ok: true,
      idempotent: false,
      transaction: {
        type: "SALE",
        mode: "CASH",
        amount: 100,
        gameId: ctx.darts.id,
        gameName: "Darts",
        payer: "Aarav",
        status: "ACTIVE",
        note: "Offline entry",
        clientRequestId: payload.clientRequestId,
        createdBy: OWNER_EMAIL,
        createdAt: saleTime,
        utr: null,
      },
    });
    expect(first.transaction.txId).toMatch(/^PG-CASH-/);
    expect(new Date(first.transaction.recordedAt).getTime()).toBeGreaterThan(new Date(saleTime).getTime());

    const replay = await txPost(req("/api/transactions", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(replay.status).toBe(200);
    expect(await json(replay)).toMatchObject({ ok: true, idempotent: true, transaction: { txId: first.transaction.txId, createdAt: saleTime } });

    const conflict = await txPost(req("/api/transactions", { method: "POST", cookie: ctx.cookie, body: { ...payload, amount: 120 } }));
    expect(conflict.status).toBe(409);
    expect((await json(conflict)).error).toBe("IDEMPOTENCY_CONFLICT");

    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);
  });

  it("enforces game and variant stake limits, including Cards fixed stake and Darts info-only options", async () => {
    const post = (body: Record<string, unknown>) =>
      txPost(req("/api/transactions", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("limit"), ...body } }));

    for (const amount of [40, 250]) {
      const res = await post({ gameId: ctx.darts.id, mode: "CASH", amount });
      expect(res.status).toBe(400);
      expect((await json(res)).error).toBe("AMOUNT_OUT_OF_RANGE");
    }

    // Cards default option is Type / Suit (₹50–₹200).
    const cardsLow = await post({ gameId: ctx.cards.id, mode: "CASH", amount: 40 });
    expect(cardsLow.status).toBe(400);
    expect((await json(cardsLow)).error).toBe("AMOUNT_OUT_OF_RANGE");
    const cardsOk = await post({ gameId: ctx.cards.id, mode: "CASH", amount: 100 });
    expect(cardsOk.status).toBe(201);
    const cardsData = await json(cardsOk);
    expect(cardsData.transaction).toMatchObject({ variantName: "Type / Suit", amount: 100, createdBy: `device:${ctx.secret.slice(0, 14)}` });

    // Both / Exact Card is fixed at ₹120.
    const bothVariant = ctx.variant("Cards", "Both / Exact Card");
    const fixedWrong = await post({ gameId: ctx.cards.id, variantId: bothVariant.id, mode: "CASH", amount: 100 });
    expect(fixedWrong.status).toBe(400);
    expect((await json(fixedWrong)).error).toBe("AMOUNT_OUT_OF_RANGE");
    const fixedOk = await post({ gameId: ctx.cards.id, variantId: bothVariant.id, mode: "CASH", amount: 120 });
    expect(fixedOk.status).toBe(201);
    expect((await json(fixedOk)).transaction).toMatchObject({ variantName: "Both / Exact Card", amount: 120 });

    // Darts level variants are payout references only — they cannot be attached to a sale.
    const infoOnly = await post({ gameId: ctx.darts.id, variantId: ctx.variant("Darts", "Level 1 · 20+ pts").id, mode: "CASH", amount: 50 });
    expect(infoOnly.status).toBe(400);
    expect((await json(infoOnly)).error).toBe("INVALID_VARIANT");

    const unknownGame = await post({ gameId: "game_does_not_exist", mode: "CASH", amount: 50 });
    expect(unknownGame.status).toBe(400);
    expect((await json(unknownGame)).error).toBe("INVALID_GAME");

    const inactive = await gamePatch(req(`/api/games/${ctx.darts.id}`, { method: "PATCH", cookie: ctx.cookie, body: { active: false } }), {
      params: Promise.resolve({ id: ctx.darts.id }),
    });
    expect(inactive.status).toBe(200);
    const inactiveSale = await post({ gameId: ctx.darts.id, mode: "CASH", amount: 50 });
    expect(inactiveSale.status).toBe(400);
    expect((await json(inactiveSale)).error).toBe("INVALID_GAME");
  });

  it("routes Squad to the bundle endpoint, forces free coupons to ₹0 and preserves leading-zero UTRs", async () => {
    const post = (body: Record<string, unknown>) =>
      txPost(req("/api/transactions", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("rule"), ...body } }));

    const squadSale = await post({ gameId: ctx.squad.id, mode: "CASH", amount: 120 });
    expect(squadSale.status).toBe(400);
    expect((await json(squadSale)).error).toBe("USE_BUNDLE_ENDPOINT");

    const squadFree = await post({ gameId: ctx.squad.id, isFree: true });
    expect(squadFree.status).toBe(400);
    expect((await json(squadFree)).error).toBe("FREE_PLAY_NOT_ALLOWED");

    const noGameFree = await post({ isFree: true });
    expect(noGameFree.status).toBe(400);
    expect((await json(noGameFree)).error).toBe("INVALID_GAME");

    // A free coupon stays ₹0 even when a bogus amount is supplied.
    const free = await post({ gameId: ctx.darts.id, isFree: true, amount: 500 });
    expect(free.status).toBe(201);
    expect((await json(free)).transaction).toMatchObject({
      type: "FREE_COUPON",
      mode: "FREE",
      amount: 0,
      gameName: "Darts",
      payer: "Loyalty 4+1",
      utr: null,
      note: "4+1 Free Play (capped at ₹50 game)",
    });
    const freeRow = await ctx.appDb.db.selectFrom("transactions").selectAll().where("type", "=", "FREE_COUPON").executeTakeFirstOrThrow();
    expect(String(freeRow.amount)).toBe("0");

    // Manual UPI with a leading-zero UTR: preserved as a string, deduplicated while active.
    const upi = await post({ gameId: ctx.darts.id, mode: "UPI_MANUAL", amount: 100, payer: "Nisha", utr: "000123456789", note: "Screenshot verified" });
    expect(upi.status).toBe(201);
    const upiData = await json(upi);
    expect(upiData.transaction).toMatchObject({ type: "SALE", mode: "UPI_MANUAL", amount: 100, utr: "000123456789", payer: "Nisha" });
    const upiRow = await ctx.appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", upiData.transaction.txId).executeTakeFirstOrThrow();
    expect(upiRow.utr).toBe("000123456789");
    expect(typeof upiRow.utr).toBe("string");

    const dupUtr = await post({ gameId: ctx.darts.id, mode: "UPI_MANUAL", amount: 50, utr: "000123456789" });
    expect(dupUtr.status).toBe(409);
    expect((await json(dupUtr)).error).toBe("DUPLICATE_UTR");

    const badMode = await post({ gameId: ctx.darts.id, mode: "UPI_AUTO", amount: 50 });
    expect(badMode.status).toBe(400);
    expect((await json(badMode)).error).toBe("INVALID_MODE");
  });
});

/* ── Squad bundles ───────────────────────────────────────────────────────── */

describe("POST /api/transactions/bundle", () => {
  it("creates three separate paid sales for the Squad and replays idempotently", async () => {
    const payload = { clientRequestId: rid("bundle"), mode: "CASH", payer: "Team Comet" };
    const res = await bundlePost(req("/api/transactions/bundle", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(res.status).toBe(201);
    const first = await json(res);
    expect(first).toMatchObject({ ok: true, idempotent: false, bundleId: payload.clientRequestId, total: 120, count: 3 });
    expect(first.transactions).toHaveLength(3);
    const txIds: string[] = first.transactions.map((t: any) => t.txId);
    expect(new Set(txIds).size).toBe(3);
    first.transactions.forEach((t: any, index: number) => {
      expect(t).toMatchObject({
        type: "SALE",
        mode: "CASH",
        gameId: ctx.squad.id,
        gameName: "Squad",
        variantName: null,
        amount: 40,
        payer: `Team Comet · Player ${index + 1}/3`,
        status: "ACTIVE",
        note: "Squad ×3 · ₹40 × 3 friends",
        createdBy: OWNER_EMAIL,
      });
      expect(t.txId).toMatch(/^PG-CASH-/);
      expect(t.clientRequestId).toBe(`${payload.clientRequestId}:${index + 1}`);
    });

    const dash = await json(await dashboardGet(req("/api/dashboard", { cookie: ctx.cookie })));
    expect(dash.summary).toMatchObject({ totalPaidSales: 3, totalRevenue: 120, cashRevenue: 120, upiRevenue: 0 });
    expect(dash.summary.byGame.Squad).toEqual({ sales: 3, revenue: 120, payouts: 0 });

    const replay = await bundlePost(req("/api/transactions/bundle", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(replay.status).toBe(200);
    const again = await json(replay);
    expect(again).toMatchObject({ ok: true, idempotent: true, count: 3, total: 120 });
    expect(again.transactions.map((t: any) => t.txId).sort()).toEqual([...txIds].sort());
    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(3);

    // Conflict: same bundle key, different mode.
    const conflict = await bundlePost(req("/api/transactions/bundle", { method: "POST", cookie: ctx.cookie, body: { ...payload, mode: "UPI_MANUAL" } }));
    expect(conflict.status).toBe(409);
    expect((await json(conflict)).error).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("works with the device key, validates input and honours explicitly configured squad games", async () => {
    const device = await bundlePost(
      req("/api/transactions/bundle", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("bundle-device"), mode: "UPI_MANUAL" } }),
    );
    expect(device.status).toBe(201);
    const deviceData = await json(device);
    expect(deviceData).toMatchObject({ count: 3, total: 120 });
    expect(deviceData.transactions[0]).toMatchObject({
      mode: "UPI_MANUAL",
      payer: "Squad · Player 1/3",
      createdBy: `device:${ctx.secret.slice(0, 14)}`,
    });

    const badMode = await bundlePost(
      req("/api/transactions/bundle", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("bundle-bad"), mode: "UPI_AUTO" } }),
    );
    expect(badMode.status).toBe(400);
    expect((await json(badMode)).error).toBe("INVALID_MODE");

    const missingId = await bundlePost(req("/api/transactions/bundle", { method: "POST", headers: secretHeaders(), body: { mode: "CASH" } }));
    expect(missingId.status).toBe(400);
    expect((await json(missingId)).error).toBe("CLIENT_REQUEST_ID_REQUIRED");

    const notSquad = await bundlePost(
      req("/api/transactions/bundle", {
        method: "POST",
        headers: secretHeaders(),
        body: { clientRequestId: rid("bundle-darts"), mode: "CASH", gameId: ctx.darts.id },
      }),
    );
    expect(notSquad.status).toBe(400);
    expect((await json(notSquad)).error).toBe("INVALID_BUNDLE_GAME");

    // Custom 2-friend squad game at ₹30 each.
    const duoRes = await gamesPost(
      req("/api/games", {
        method: "POST",
        cookie: ctx.cookie,
        body: { name: "Duo Dash", description: "2 friends", minAmount: 30, maxAmount: 30, defaultAmount: 30, isSquadBundle: true, bundleCount: 2, sortOrder: 4 },
      }),
    );
    expect(duoRes.status).toBe(201);
    const duo = (await json(duoRes)).game;
    const duoBundle = await bundlePost(
      req("/api/transactions/bundle", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("duo"), mode: "CASH", gameId: duo.id } }),
    );
    expect(duoBundle.status).toBe(201);
    const duoData = await json(duoBundle);
    expect(duoData).toMatchObject({ count: 2, total: 60 });
    expect(duoData.transactions.every((t: any) => t.amount === 30 && t.gameName === "Duo Dash")).toBe(true);
  });
});

/* ── Payouts ─────────────────────────────────────────────────────────────── */

describe("POST /api/payouts", () => {
  it("records winner payouts outside stake limits, never as revenue", async () => {
    const exact = ctx.variant("Cards", "Both / Exact Card");
    const payload = {
      clientRequestId: rid("payout"),
      gameId: ctx.cards.id,
      variantId: exact.id,
      amount: 480,
      payer: "Kabir",
      mode: "CASH",
      note: "Exact card hit",
    };
    const res = await payoutsPost(req("/api/payouts", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(res.status).toBe(201);
    const data = await json(res);
    expect(data).toMatchObject({
      ok: true,
      idempotent: false,
      transaction: {
        type: "PAYOUT",
        mode: "CASH",
        amount: 480,
        gameId: ctx.cards.id,
        gameName: "Cards",
        variantName: "Both / Exact Card",
        payer: "Kabir",
        note: "Exact card hit",
        utr: null,
        status: "ACTIVE",
        createdBy: OWNER_EMAIL,
      },
    });
    expect(data.transaction.txId).toMatch(/^PG-OUT-/);

    const replay = await payoutsPost(req("/api/payouts", { method: "POST", cookie: ctx.cookie, body: payload }));
    expect(replay.status).toBe(200);
    expect(await json(replay)).toMatchObject({ ok: true, idempotent: true, transaction: { txId: data.transaction.txId } });

    // Default mode CASH, note falls back to the variant name, and the device key can post payouts.
    const second = await payoutsPost(
      req("/api/payouts", {
        method: "POST",
        headers: secretHeaders(),
        body: { clientRequestId: rid("payout"), gameId: ctx.cards.id, variantName: "Number / Rank", amount: 300, winner: "Rohit" },
      }),
    );
    expect(second.status).toBe(201);
    expect((await json(second)).transaction).toMatchObject({ mode: "CASH", payer: "Rohit", note: "Number / Rank", amount: 300 });

    const dash = await json(await dashboardGet(req("/api/dashboard", { cookie: ctx.cookie })));
    expect(dash.summary).toMatchObject({
      totalPaidSales: 0,
      totalRevenue: 0,
      cashRevenue: 0,
      totalPayouts: 780,
      netProfit: -780,
    });
    expect(dash.summary.byGame.Cards).toEqual({ sales: 0, revenue: 0, payouts: 780 });
    expect(dash.transactions).toHaveLength(2);

    const badMode = await payoutsPost(
      req("/api/payouts", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("payout"), amount: 50, mode: "FREE" } }),
    );
    expect(badMode.status).toBe(400);
    expect((await json(badMode)).error).toBe("INVALID_MODE");

    const zero = await payoutsPost(req("/api/payouts", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("payout"), amount: 0 } }));
    expect(zero.status).toBe(400);

    const anon = await payoutsPost(req("/api/payouts", { method: "POST", body: { clientRequestId: rid("payout"), amount: 50 } }));
    expect(anon.status).toBe(401);
  });
});

/* ── End-to-end ledger flow: assign, void, dashboard, audit, CSV ─────────── */

describe("Ledger lifecycle routes", () => {
  it("webhook → assign → cash → payout → free → dashboard → void → audit → CSV", async () => {
    // 1. Auto-UPI credit lands Unassigned.
    const hook = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul Sharma paid you ₹50 · UPI Ref No 004455660001") }),
    );
    expect(hook.status).toBe(201);
    const txUpi = (await json(hook)).transaction;

    // 2. Assign the credit to Darts.
    const assign = await assignGamePatch(
      req(`/api/transactions/${txUpi.txId}/assign-game`, { method: "PATCH", cookie: ctx.cookie, body: { gameId: ctx.darts.id } }),
      { params: Promise.resolve({ txId: txUpi.txId }) },
    );
    expect(assign.status).toBe(200);
    expect((await json(assign)).transaction).toMatchObject({ txId: txUpi.txId, gameId: ctx.darts.id, gameName: "Darts", variantId: null, mode: "UPI_AUTO" });

    // 3. Manual cash sale + payout + free coupon.
    const cash = await txPost(
      req("/api/transactions", {
        method: "POST",
        cookie: ctx.cookie,
        body: { clientRequestId: rid("life-cash"), gameId: ctx.darts.id, mode: "CASH", amount: 100, payer: "Aarav" },
      }),
    );
    expect(cash.status).toBe(201);
    const txCash = (await json(cash)).transaction;

    const payout = await payoutsPost(
      req("/api/payouts", {
        method: "POST",
        cookie: ctx.cookie,
        body: {
          clientRequestId: rid("life-payout"),
          gameId: ctx.darts.id,
          variantId: ctx.variant("Darts", "Level 1 · 20+ pts").id,
          amount: 120,
          payer: "Aarav",
          note: "₹100 stake · 1.2x payout",
        },
      }),
    );
    expect(payout.status).toBe(201);
    const txPayout = (await json(payout)).transaction;
    expect(txPayout).toMatchObject({ type: "PAYOUT", mode: "CASH", variantName: "Level 1 · 20+ pts", amount: 120 });

    const free = await txPost(
      req("/api/transactions", { method: "POST", cookie: ctx.cookie, body: { clientRequestId: rid("life-free"), gameId: ctx.darts.id, isFree: true } }),
    );
    expect(free.status).toBe(201);
    const txFree = (await json(free)).transaction;

    // 4. Dashboard before voiding.
    const dash1 = await json(await dashboardGet(req("/api/dashboard", { cookie: ctx.cookie })));
    expect(dash1).toMatchObject({ ok: true, stall: { id: ctx.stallId, currency: "INR" } });
    expect(dash1.summary).toMatchObject({
      totalPaidSales: 2,
      freePlaysCount: 1,
      totalRevenue: 150,
      cashRevenue: 100,
      upiAutoRevenue: 50,
      upiManualRevenue: 0,
      upiRevenue: 50,
      totalPayouts: 120,
      netProfit: 30,
      voidedCount: 0,
    });
    expect(dash1.summary.byGame.Darts).toEqual({ sales: 2, revenue: 150, payouts: 120 });
    expect(dash1.summary.byGame.Cards).toEqual({ sales: 0, revenue: 0, payouts: 0 });
    expect(dash1.summary.byGame.Unassigned).toEqual({ sales: 0, revenue: 0, payouts: 0 });
    expect(dash1.transactions).toHaveLength(4);
    expect(dash1.filters).toEqual({ limit: 100, mode: "", includeVoided: false });
    expect(typeof dash1.generatedAt).toBe("string");

    // 5. Filters and limits.
    expect((await json(await dashboardGet(req("/api/dashboard?mode=CASH", { cookie: ctx.cookie })))).transactions.map((t: any) => t.txId)).toEqual([txCash.txId]);
    expect((await json(await dashboardGet(req("/api/dashboard?mode=PAYOUT", { cookie: ctx.cookie })))).transactions.map((t: any) => t.txId)).toEqual([txPayout.txId]);
    expect((await json(await dashboardGet(req("/api/dashboard?mode=FREE", { cookie: ctx.cookie })))).transactions.map((t: any) => t.txId)).toEqual([txFree.txId]);
    expect((await json(await dashboardGet(req("/api/dashboard?mode=UPI_AUTO", { cookie: ctx.cookie })))).transactions.map((t: any) => t.txId)).toEqual([txUpi.txId]);
    expect((await json(await dashboardGet(req("/api/dashboard?mode=ALL&limit=2", { cookie: ctx.cookie })))).transactions).toHaveLength(2);
    const badMode = await dashboardGet(req("/api/dashboard?mode=BOGUS", { cookie: ctx.cookie }));
    expect(badMode.status).toBe(400);
    expect((await json(badMode)).error).toBe("INVALID_MODE");
    expect((await dashboardGet(req("/api/dashboard"))).status).toBe(401);

    // 6. Soft void: cash via owner session, auto-UPI via device key.
    const voidCash = await voidPost(
      req(`/api/transactions/${txCash.txId}/void`, { method: "POST", cookie: ctx.cookie, body: { reason: "Keyed twice at rush" } }),
      { params: Promise.resolve({ txId: txCash.txId }) },
    );
    expect(voidCash.status).toBe(200);
    const voidedCash = await json(voidCash);
    expect(voidedCash).toMatchObject({
      ok: true,
      alreadyVoided: false,
      transaction: { txId: txCash.txId, status: "VOIDED", voidReason: "Keyed twice at rush", amount: 100 },
    });
    expect(typeof voidedCash.transaction.voidedAt).toBe("string");

    const voidAgain = await voidPost(
      req(`/api/transactions/${txCash.txId}/void`, { method: "POST", cookie: ctx.cookie, body: { reason: "again" } }),
      { params: Promise.resolve({ txId: txCash.txId }) },
    );
    expect(voidAgain.status).toBe(200);
    expect(await json(voidAgain)).toMatchObject({ ok: true, alreadyVoided: true, transaction: { status: "VOIDED", voidReason: "Keyed twice at rush" } });

    const voidUpi = await voidPost(
      req(`/api/transactions/${txUpi.txId}/void`, { method: "POST", headers: secretHeaders(), body: { reason: "Customer chargeback" } }),
      { params: Promise.resolve({ txId: txUpi.txId }) },
    );
    expect(voidUpi.status).toBe(200);
    expect((await json(voidUpi)).transaction).toMatchObject({ txId: txUpi.txId, status: "VOIDED", voidReason: "Customer chargeback" });

    // 7. Dashboard after voiding: totals drop, voided rows listed only when asked.
    const dash2 = await json(await dashboardGet(req("/api/dashboard", { cookie: ctx.cookie })));
    expect(dash2.summary).toMatchObject({
      totalPaidSales: 0,
      freePlaysCount: 1,
      totalRevenue: 0,
      cashRevenue: 0,
      upiAutoRevenue: 0,
      upiRevenue: 0,
      totalPayouts: 120,
      netProfit: -120,
      voidedCount: 2,
    });
    expect(dash2.summary.byGame.Darts).toEqual({ sales: 0, revenue: 0, payouts: 120 });
    expect(dash2.transactions.map((t: any) => t.txId).sort()).toEqual([txFree.txId, txPayout.txId].sort());

    const dashAll = await json(await dashboardGet(req("/api/dashboard?includeVoided=true&limit=500", { cookie: ctx.cookie })));
    expect(dashAll.transactions).toHaveLength(4);
    expect(dashAll.filters).toEqual({ limit: 500, mode: "", includeVoided: true });
    expect(dashAll.transactions.filter((t: any) => t.status === "VOIDED")).toHaveLength(2);

    // 8. Guards on invalid follow-up mutations.
    const assignVoided = await assignGamePatch(
      req(`/api/transactions/${txUpi.txId}/assign-game`, { method: "PATCH", cookie: ctx.cookie, body: { gameId: ctx.cards.id } }),
      { params: Promise.resolve({ txId: txUpi.txId }) },
    );
    expect(assignVoided.status).toBe(409);
    expect((await json(assignVoided)).error).toBe("TX_VOIDED");

    const assignPayout = await assignGamePatch(
      req(`/api/transactions/${txPayout.txId}/assign-game`, { method: "PATCH", cookie: ctx.cookie, body: { gameId: ctx.darts.id } }),
      { params: Promise.resolve({ txId: txPayout.txId }) },
    );
    expect(assignPayout.status).toBe(400);
    expect((await json(assignPayout)).error).toBe("NOT_ASSIGNABLE");

    const assignBadGame = await assignGamePatch(
      req(`/api/transactions/${txFree.txId}/assign-game`, { method: "PATCH", cookie: ctx.cookie, body: { gameId: "nope" } }),
      { params: Promise.resolve({ txId: txFree.txId }) },
    );
    expect(assignBadGame.status).toBe(400);
    expect((await json(assignBadGame)).error).toBe("INVALID_GAME");

    const voidUnknown = await voidPost(
      req("/api/transactions/PG-NOPE/void", { method: "POST", cookie: ctx.cookie, body: { reason: "n/a" } }),
      { params: Promise.resolve({ txId: "PG-NOPE" }) },
    );
    expect(voidUnknown.status).toBe(404);
    expect((await json(voidUnknown)).error).toBe("TRANSACTION_NOT_FOUND");

    // 9. Audit trail: both voids and the assignment are kept.
    const audit = await ctx.appDb.db.selectFrom("audit_events").selectAll().where("stall_id", "=", ctx.stallId).orderBy("id", "desc").execute();
    expect(audit.map((a) => a.action)).toEqual(["TX_VOIDED", "TX_VOIDED", "GAME_ASSIGNED"]);
    expect(audit[0]).toMatchObject({ tx_id: txUpi.txId, detail: "Customer chargeback · by device:" + ctx.secret.slice(0, 14) });
    expect(audit[1]).toMatchObject({ tx_id: txCash.txId, detail: `Keyed twice at rush · by ${OWNER_EMAIL}` });
    expect(audit[2]).toMatchObject({ tx_id: txUpi.txId, detail: `Unassigned → Darts by ${OWNER_EMAIL}` });

    // 10. CSV exports: active only by default, all rows with includeVoided=true.
    const activeCsvRes = await csvGet(req("/api/export/csv", { cookie: ctx.cookie }));
    expect(activeCsvRes.status).toBe(200);
    expect(activeCsvRes.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(activeCsvRes.headers.get("x-stallsync-rows")).toBe("2");
    expect(activeCsvRes.headers.get("content-disposition")).toMatch(/^attachment; filename="stallsync-panda-games-kaleidoscope-winter-carnival-transactions-\d{4}-\d{2}-\d{2}\.csv"$/);
    const activeCsv = await activeCsvRes.text();
    expect(activeCsv.endsWith("\r\n")).toBe(true);
    const activeLines = csvLines(activeCsv);
    expect(activeLines).toHaveLength(3);
    expect(activeLines[0]).toBe(
      "tx_id,created_at,type,mode,game_name,variant_name,amount,currency,payer,utr,status,void_reason,voided_at,note,fingerprint,client_request_id",
    );
    expect(activeCsv).not.toContain(txCash.txId);
    expect(activeCsv).not.toContain(txUpi.txId);
    expect(activeCsv).toContain(txPayout.txId);
    expect(activeCsv).toContain(txFree.txId);
    // Payout is never negative in the export; it is identified by its type column.
    expect(activeCsv).toMatch(new RegExp(`${txPayout.txId},[^\\r\\n]*,PAYOUT,CASH,Darts,Level 1 · 20\\+ pts,120\\.00,INR,Aarav,,ACTIVE,`));

    const allCsvRes = await csvGet(req("/api/export/csv?includeVoided=true", { cookie: ctx.cookie }));
    expect(allCsvRes.headers.get("x-stallsync-rows")).toBe("4");
    const allCsv = await allCsvRes.text();
    const allLines = csvLines(allCsv);
    expect(allLines).toHaveLength(5);
    expect(allLines.filter((line) => line.includes(",VOIDED,"))).toHaveLength(2);
    // Leading-zero UTR survives both voiding and CSV export.
    expect(allCsv).toMatch(new RegExp(`${txUpi.txId},[^\\r\\n]*,UPI_AUTO,Darts,,50\\.00,INR,Rahul Sharma,004455660001,VOIDED,Customer chargeback,`));
    expect(allCsv).toContain(`${txCash.txId},`);
    expect(allCsv).toContain("Keyed twice at rush");

    // CSV export is also reachable with a Bearer device key; anonymous is refused.
    const bearerCsv = await csvGet(req("/api/export/csv", { headers: { authorization: `Bearer ${ctx.secret}` } }));
    expect(bearerCsv.status).toBe(200);
    expect((await csvGet(req("/api/export/csv"))).status).toBe(401);
  });
});

/* ── CSV hardening ───────────────────────────────────────────────────────── */

describe("GET /api/export/csv", () => {
  it("preserves UTR leading zeros and guards against spreadsheet formula injection", async () => {
    const webhook = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: webhookPayload(
          "Rs.500.00 credited to a/c XX4321 on 20-12-26 by UPI from NEHA PATEL (UPI Ref No 001234567890). Avl Bal: Rs 12,450.75",
          "HDFC Bank",
        ),
      }),
    );
    expect(webhook.status).toBe(201);

    const manualUpi = await txPost(
      req("/api/transactions", {
        method: "POST",
        cookie: ctx.cookie,
        body: { clientRequestId: rid("csv-upi"), gameId: ctx.darts.id, mode: "UPI_MANUAL", amount: 100, payer: "Nisha", utr: "009988776655" },
      }),
    );
    expect(manualUpi.status).toBe(201);

    const formula = await txPost(
      req("/api/transactions", {
        method: "POST",
        cookie: ctx.cookie,
        body: {
          clientRequestId: rid("csv-formula"),
          gameId: ctx.darts.id,
          mode: "CASH",
          amount: 50,
          payer: "@Aarav",
          note: '=HYPERLINK("http://evil.example","click")',
        },
      }),
    );
    expect(formula.status).toBe(201);
    const formulaTx = (await json(formula)).transaction;

    const voided = await voidPost(
      req(`/api/transactions/${formulaTx.txId}/void`, { method: "POST", cookie: ctx.cookie, body: { reason: "=cmd|' /C calc'!A0" } }),
      { params: Promise.resolve({ txId: formulaTx.txId }) },
    );
    expect(voided.status).toBe(200);

    // Default export: 2 active rows, both UTRs intact with leading zeros.
    const activeRes = await csvGet(req("/api/export/csv", { cookie: ctx.cookie }));
    expect(activeRes.headers.get("x-stallsync-rows")).toBe("2");
    const activeCsv = await activeRes.text();
    const activeLines = csvLines(activeCsv);
    expect(activeLines).toHaveLength(3);
    expect(activeCsv).toContain(",NEHA PATEL,001234567890,ACTIVE,");
    expect(activeCsv).toContain(",Nisha,009988776655,ACTIVE,");
    expect(activeCsv).not.toContain(formulaTx.txId);

    // includeVoided=true: guarded cells + voided row.
    const allRes = await csvGet(req("/api/export/csv?includeVoided=true", { cookie: ctx.cookie }));
    expect(allRes.headers.get("x-stallsync-rows")).toBe("3");
    const allCsv = await allRes.text();
    expect(csvLines(allCsv)).toHaveLength(4);
    expect(allCsv).toContain(",'@Aarav,,");
    expect(allCsv).toContain("\"'=HYPERLINK(\"\"http://evil.example\"\",\"\"click\"\")\"");
    expect(allCsv).toContain(",'=cmd|' /C calc'!A0,");
    // Raw unguarded formulas never appear at the start of a cell.
    expect(allCsv).not.toMatch(/,=HYPERLINK/);
    expect(allCsv).not.toMatch(/,@Aarav/);

    expect((await csvGet(req("/api/export/csv"))).status).toBe(401);
  });
});

/* ── Raw logs ────────────────────────────────────────────────────────────── */

describe("GET /api/logs", () => {
  it("returns newest-first raw logs, respects outcome filters and keeps global stats", async () => {
    const accepted = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul Sharma paid you ₹50 · UPI Ref No 004455660010") }),
    );
    expect(accepted.status).toBe(201);
    const txId = (await json(accepted)).txId;

    const ignored = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: webhookPayload("Rs.500.00 debited from a/c XX4321 to VPA rahul@okaxis. Avl Bal: Rs 12,450.75", "HDFC Bank"),
      }),
    );
    expect(ignored.status).toBe(200);

    const duplicate = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul Sharma paid you ₹50 · UPI Ref No 004455660010") }),
    );
    expect(duplicate.status).toBe(200);

    const malformed = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", headers: { ...secretHeaders(), "content-type": "application/json" }, body: "{oops" }),
    );
    expect(malformed.status).toBe(400);

    const unauthorized = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Someone paid you ₹50", "GPay", "wrong-secret") }),
    );
    expect(unauthorized.status).toBe(401);

    expect((await logsGet(req("/api/logs"))).status).toBe(401);

    const res = await logsGet(req("/api/logs?limit=50", { cookie: ctx.cookie }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const data = await json(res);
    expect(data.stats).toEqual({ total: 4, accepted: 1, duplicate: 1, ignored: 1, rejected: 1, error: 0 });
    expect(data.logs).toHaveLength(4);
    // Newest first: malformed request logged last; the unauthorized log is unattached and never shown.
    expect(data.logs.map((l: any) => l.outcome)).toEqual(["REJECTED", "DUPLICATE", "IGNORED", "ACCEPTED"]);
    expect(data.logs[0]).toMatchObject({ outcome: "REJECTED", reason: "INVALID_JSON", rawText: "{oops", source: "json", txId: null });
    expect(data.logs[1]).toMatchObject({ outcome: "DUPLICATE", reason: "DUPLICATE_UTR", parsedAmount: 50, parsedUtr: "004455660010" });
    expect(data.logs[2]).toMatchObject({ outcome: "IGNORED", reason: "IS_DEBIT", parsedAmount: null });
    expect(data.logs[3]).toMatchObject({
      outcome: "ACCEPTED",
      reason: "ACCEPTED",
      source: "macrodroid",
      rawTitle: "Google Pay",
      rawText: "Rahul Sharma paid you ₹50 · UPI Ref No 004455660010",
      parsedAmount: 50,
      parsedUtr: "004455660010",
      parsedPayer: "Rahul Sharma",
      txId,
    });
    expect(typeof data.logs[3].id).toBe("number");
    expect(typeof data.generatedAt).toBe("string");

    // Outcome filter narrows the rows but stats stay stall-wide.
    const filtered = await json(await logsGet(req("/api/logs?outcome=IGNORED&limit=10", { headers: { authorization: `Bearer ${ctx.secret}` } })));
    expect(filtered.logs).toHaveLength(1);
    expect(filtered.logs[0]).toMatchObject({ outcome: "IGNORED", reason: "IS_DEBIT" });
    expect(filtered.stats).toEqual({ total: 4, accepted: 1, duplicate: 1, ignored: 1, rejected: 1, error: 0 });

    const limitOne = await json(await logsGet(req("/api/logs?limit=1", { cookie: ctx.cookie })));
    expect(limitOne.logs).toHaveLength(1);
    expect(limitOne.logs[0].outcome).toBe("REJECTED");

    expect(await ctx.appDb.db.selectFrom("transactions").selectAll().execute()).toHaveLength(1);
  });
});

/* ── Setup, key rotation, stall & games configuration ────────────────────── */

describe("Setup, stall profile and game configuration routes", () => {
  it("setup requires an owner session and returns the webhook URL, key and MacroDroid template", async () => {
    expect((await setupGet(req("/api/setup"))).status).toBe(401);
    // The device key can sell, but it cannot read the key back or rotate it.
    expect((await setupGet(req("/api/setup", { headers: secretHeaders() }))).status).toBe(401);
    expect((await setupPost(req("/api/setup", { method: "POST", headers: secretHeaders() }))).status).toBe(401);

    const res = await setupGet(req("/api/setup", { cookie: ctx.cookie }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const data = await json(res);
    expect(data).toMatchObject({
      ok: true,
      webhookSecret: ctx.secret,
      webhookSecretPrefix: ctx.secret.slice(0, 14),
      webhookUrl: `${APP}/api/webhooks/upi`,
      magicLinkEmailConfigured: false,
      stall: { id: ctx.stallId, currency: "INR" },
    });
    expect(data.macroDroidTemplate).toContain(`"secret": "${ctx.secret}"`);
    expect(data.macroDroidTemplate).toContain("{not_title}");
    expect(data.macroDroidTemplate).toContain("{not_text}");
    expect(data.curlExample).toContain(`${APP}/api/webhooks/upi`);
    expect(data.curlExample).toContain(ctx.secret);
    expect(data.stall).not.toHaveProperty("webhook_secret_hash");
    expect(data.stall).not.toHaveProperty("webhook_secret_enc");

    const crossOrigin = await setupGet(
      req("/api/setup", { cookie: ctx.cookie, headers: { origin: "http://evil.example", host: "localhost:3000" } }),
    );
    expect(crossOrigin.status).toBe(403);
    expect((await json(crossOrigin)).error).toBe("BAD_ORIGIN");
  });

  it("rotating the webhook key invalidates the old key immediately", async () => {
    const rotate = await setupPost(req("/api/setup", { method: "POST", cookie: ctx.cookie }));
    expect(rotate.status).toBe(200);
    const rotated = await json(rotate);
    expect(rotated).toMatchObject({ ok: true, regenerated: true, webhookUrl: `${APP}/api/webhooks/upi`, webhookSecretPrefix: rotated.webhookSecret.slice(0, 14) });
    expect(rotated.webhookSecret).toMatch(/^pgw_live_/);
    expect(rotated.webhookSecret).not.toBe(ctx.secret);
    expect(rotated.macroDroidTemplate).toContain(rotated.webhookSecret);
    expect(rotated.curlExample).toContain(rotated.webhookSecret);

    const oldKey = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul paid you ₹50", "GPay", ctx.secret) }),
    );
    expect(oldKey.status).toBe(401);
    expect((await json(oldKey)).error).toBe("UNAUTHORIZED");

    const newKey = await webhookPost(
      req("/api/webhooks/upi", { method: "POST", body: webhookPayload("Rahul paid you ₹50 · UPI Ref No 007700110022", "GPay", rotated.webhookSecret) }),
    );
    expect(newKey.status).toBe(201);
    expect((await json(newKey)).transaction).toMatchObject({ utr: "007700110022", amount: 50 });

    // Old key no longer works on GET routes either; new key does.
    expect((await dashboardGet(req("/api/dashboard", { headers: secretHeaders(ctx.secret) }))).status).toBe(401);
    expect((await dashboardGet(req("/api/dashboard", { headers: secretHeaders(rotated.webhookSecret) }))).status).toBe(200);

    const fresh = await json(await setupGet(req("/api/setup", { cookie: ctx.cookie })));
    expect(fresh.webhookSecret).toBe(rotated.webhookSecret);
    expect(fresh.stall.webhookSecretPrefix).toBe(rotated.webhookSecret.slice(0, 14));
  });

  it("updates the stall profile with validation and owner-only access", async () => {
    const res = await stallPatch(
      req("/api/stall", { method: "PATCH", cookie: ctx.cookie, body: { name: "Panda Games — Riverside", currency: "inr" } }),
    );
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({
      ok: true,
      stall: { id: ctx.stallId, name: "Panda Games — Riverside", currency: "INR", webhookSecretPrefix: ctx.secret.slice(0, 14) },
    });

    const session = await json(await sessionGet(req("/api/auth/session", { cookie: ctx.cookie })));
    expect(session.stall).toMatchObject({ name: "Panda Games — Riverside", currency: "INR" });

    const viaSecret = await stallPatch(req("/api/stall", { method: "PATCH", headers: secretHeaders(), body: { name: "Device Rename" } }));
    expect(viaSecret.status).toBe(401);

    const badCurrency = await stallPatch(req("/api/stall", { method: "PATCH", cookie: ctx.cookie, body: { currency: "RUPEE" } }));
    expect(badCurrency.status).toBe(400);
    expect((await json(badCurrency)).error).toBe("VALIDATION_ERROR");

    const badName = await stallPatch(req("/api/stall", { method: "PATCH", cookie: ctx.cookie, body: { name: "A" } }));
    expect(badName.status).toBe(400);
    expect((await json(badName)).error).toBe("VALIDATION_ERROR");

    const empty = await stallPatch(req("/api/stall", { method: "PATCH", cookie: ctx.cookie, body: {} }));
    expect(empty.status).toBe(400);
    expect((await json(empty)).error).toBe("VALIDATION_ERROR");

    // Failed updates never partially apply.
    const row = await ctx.appDb.db.selectFrom("stalls").selectAll().where("id", "=", ctx.stallId).executeTakeFirstOrThrow();
    expect(row.name).toBe("Panda Games — Riverside");
    expect(row.currency).toBe("INR");
  });

  it("creates games, applies fixed-stake and bundle defaults, and validates every field", async () => {
    const anon = await gamesGet(req("/api/games"));
    expect(anon.status).toBe(401);
    expect((await gamesGet(req("/api/games", { headers: secretHeaders() }))).status).toBe(200);

    const newGame = {
      name: "Ring Toss",
      description: "3 rings · land one to win",
      rulesText: "Land a ring on a bottle to win.",
      minAmount: 30,
      maxAmount: 200,
      defaultAmount: 50,
      sortOrder: 9,
      isSquadBundle: false,
      bundleCount: 5, // forced to 1 for non-squad games
      variants: [
        { name: "Single Ring", selectable: true, minAmount: 30, maxAmount: 90, multiplier: 2, payoutNote: "2x payout" },
        { name: "Exact Bottle", selectable: false, fixedAmount: 120, minAmount: 50, maxAmount: 90, multiplier: 4, payoutNote: "Fixed ₹120" },
      ],
    };
    const viaSecret = await gamesPost(req("/api/games", { method: "POST", headers: secretHeaders(), body: newGame }));
    expect(viaSecret.status).toBe(401);

    const created = await gamesPost(req("/api/games", { method: "POST", cookie: ctx.cookie, body: newGame }));
    expect(created.status).toBe(201);
    const game = (await json(created)).game;
    expect(game).toMatchObject({
      name: "Ring Toss",
      description: "3 rings · land one to win",
      rulesText: "Land a ring on a bottle to win.",
      minAmount: 30,
      maxAmount: 200,
      defaultAmount: 50,
      sortOrder: 9,
      isSquadBundle: false,
      bundleCount: 1,
      active: true,
    });
    expect(game.id).toMatch(/^game_/);
    expect(game.variants).toHaveLength(2);
    expect(game.variants[0]).toMatchObject({ name: "Single Ring", selectable: true, minAmount: 30, maxAmount: 90, fixedAmount: null, multiplier: 2, payoutNote: "2x payout", sortOrder: 1, active: true });
    // fixedAmount forces min = max = fixed, regardless of what was typed.
    expect(game.variants[1]).toMatchObject({ name: "Exact Bottle", selectable: false, minAmount: 120, maxAmount: 120, fixedAmount: 120, multiplier: 4, payoutNote: "Fixed ₹120", sortOrder: 2 });

    const listed = await json(await gamesGet(req("/api/games", { headers: secretHeaders() })));
    expect(listed.games.map((g: any) => g.name)).toEqual(["Darts", "Cards", "Squad", "Ring Toss"]);

    // A sale on the new game works through the manual route.
    const sale = await txPost(
      req("/api/transactions", {
        method: "POST",
        headers: secretHeaders(),
        body: { clientRequestId: rid("ring"), gameId: game.id, variantName: "Single Ring", mode: "CASH", amount: 90 },
      }),
    );
    expect(sale.status).toBe(201);
    expect((await json(sale)).transaction).toMatchObject({ gameName: "Ring Toss", variantName: "Single Ring", amount: 90 });

    // Validation matrix.
    const invalidCases: Array<[string, Record<string, unknown>, number, string]> = [
      ["duplicate name (case-insensitive)", { ...newGame, name: "ring toss" }, 409, "GAME_NAME_TAKEN"],
      ["reserved name", { ...newGame, name: "unassigned" }, 400, "VALIDATION_ERROR"],
      ["empty name", { ...newGame, name: "   " }, 400, "VALIDATION_ERROR"],
      ["name too long", { ...newGame, name: "x".repeat(41) }, 400, "VALIDATION_ERROR"],
      ["fractional amount", { ...newGame, name: "Fraction", minAmount: 30.5 }, 400, "VALIDATION_ERROR"],
      ["max below min", { ...newGame, name: "Inverted", minAmount: 100, maxAmount: 50 }, 400, "VALIDATION_ERROR"],
      ["default outside range", { ...newGame, name: "Defaultish", defaultAmount: 250 }, 400, "VALIDATION_ERROR"],
      ["amount over 50000", { ...newGame, name: "Too Big", maxAmount: 50001 }, 400, "VALIDATION_ERROR"],
      ["duplicate option names", { ...newGame, name: "Dup Options", variants: [{ name: "Same", minAmount: 30, maxAmount: 90, multiplier: 2 }, { name: " same ", multiplier: 3 }] }, 400, "VALIDATION_ERROR"],
      ["zero multiplier", { ...newGame, name: "Zero Mult", variants: [{ name: "A", minAmount: 30, maxAmount: 90, multiplier: 0 }] }, 400, "VALIDATION_ERROR"],
      ["multiplier over 100", { ...newGame, name: "Huge Mult", variants: [{ name: "A", minAmount: 30, maxAmount: 90, multiplier: 101 }] }, 400, "VALIDATION_ERROR"],
      ["variant min above max", { ...newGame, name: "Bad Variant", variants: [{ name: "A", minAmount: 90, maxAmount: 30, multiplier: 1.5 }] }, 400, "VALIDATION_ERROR"],
      ["squad with 1 friend", { ...newGame, name: "Lonely Squad", isSquadBundle: true, bundleCount: 1 }, 400, "VALIDATION_ERROR"],
      ["squad with 11 friends", { ...newGame, name: "Huge Squad", isSquadBundle: true, bundleCount: 11 }, 400, "VALIDATION_ERROR"],
    ];
    for (const [label, body, status, code] of invalidCases) {
      const res = await gamesPost(req("/api/games", { method: "POST", cookie: ctx.cookie, body }));
      const payload = await json(res);
      expect({ label, status: res.status, code: payload.error }).toEqual({ label, status, code });
    }

    // Nothing invalid was persisted.
    const after = await json(await gamesGet(req("/api/games?includeInactive=true", { cookie: ctx.cookie })));
    expect(after.games).toHaveLength(4);
  });

  it("toggles games off the register, full-updates options, and blocks non-owner or unknown updates", async () => {
    const createRes = await gamesPost(
      req("/api/games", {
        method: "POST",
        cookie: ctx.cookie,
        body: {
          name: "Hook a Duck",
          minAmount: 40,
          maxAmount: 120,
          defaultAmount: 60,
          sortOrder: 5,
          variants: [{ name: "Classic", selectable: true, minAmount: 40, maxAmount: 120, multiplier: 2 }],
        },
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await json(createRes)).game;

    // Toggle-only PATCH hides it from POS-facing listings but keeps it with includeInactive.
    const off = await gamePatch(req(`/api/games/${created.id}`, { method: "PATCH", cookie: ctx.cookie, body: { active: false } }), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(off.status).toBe(200);
    expect((await json(off)).game).toMatchObject({ id: created.id, active: false, variants: [{ name: "Classic" }] });

    const activeList = await json(await gamesGet(req("/api/games", { cookie: ctx.cookie })));
    expect(activeList.games.map((g: any) => g.name)).toEqual(["Darts", "Cards", "Squad"]);
    const allList = await json(await gamesGet(req("/api/games?includeInactive=true", { cookie: ctx.cookie })));
    expect(allList.games.map((g: any) => g.name)).toEqual(["Darts", "Cards", "Squad", "Hook a Duck"]);
    expect(allList.games.find((g: any) => g.id === created.id)).toMatchObject({ active: false });

    const blockedSale = await txPost(
      req("/api/transactions", { method: "POST", headers: secretHeaders(), body: { clientRequestId: rid("duck"), gameId: created.id, mode: "CASH", amount: 60 } }),
    );
    expect(blockedSale.status).toBe(400);
    expect((await json(blockedSale)).error).toBe("INVALID_GAME");

    // Toggle back on.
    const on = await gamePatch(req(`/api/games/${created.id}`, { method: "PATCH", cookie: ctx.cookie, body: { active: true } }), {
      params: Promise.resolve({ id: created.id }),
    });
    expect((await json(on)).game).toMatchObject({ active: true });

    // Full update (no active flag → defaults to active: true) replaces the option list.
    const update = await gamePatch(
      req(`/api/games/${created.id}`, {
        method: "PATCH",
        cookie: ctx.cookie,
        body: {
          name: "Hook a Duck Pro",
          description: "Updated booth",
          rulesText: "Every duck wins a prize.",
          minAmount: 50,
          maxAmount: 150,
          defaultAmount: 100,
          sortOrder: 6,
          isSquadBundle: false,
          variants: [
            { name: "Classic", selectable: true, fixedAmount: 60, multiplier: 2, payoutNote: "Fixed ₹60 · 2x" },
            { name: "Golden Duck", selectable: false, minAmount: 50, maxAmount: 150, multiplier: 3, payoutNote: "3x payout" },
          ],
        },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(update.status).toBe(200);
    const updated = (await json(update)).game;
    expect(updated).toMatchObject({ name: "Hook a Duck Pro", description: "Updated booth", minAmount: 50, maxAmount: 150, defaultAmount: 100, sortOrder: 6, active: true });
    expect(updated.variants).toHaveLength(2);
    expect(updated.variants[0]).toMatchObject({ name: "Classic", selectable: true, fixedAmount: 60, minAmount: 60, maxAmount: 60, multiplier: 2, sortOrder: 1, payoutNote: "Fixed ₹60 · 2x" });
    expect(updated.variants[1]).toMatchObject({ name: "Golden Duck", selectable: false, fixedAmount: null, minAmount: 50, maxAmount: 150, multiplier: 3, sortOrder: 2 });
    expect(updated.variants[0].id).not.toBe(created.variants[0].id);

    // Permissions and unknown ids.
    const viaSecret = await gamePatch(req(`/api/games/${created.id}`, { method: "PATCH", headers: secretHeaders(), body: { active: false } }), {
      params: Promise.resolve({ id: created.id }),
    });
    expect(viaSecret.status).toBe(401);

    const unknownToggle = await gamePatch(req("/api/games/game_missing", { method: "PATCH", cookie: ctx.cookie, body: { active: false } }), {
      params: Promise.resolve({ id: "game_missing" }),
    });
    expect(unknownToggle.status).toBe(404);
    expect((await json(unknownToggle)).error).toBe("GAME_NOT_FOUND");

    const unknownFull = await gamePatch(
      req("/api/games/game_missing", {
        method: "PATCH",
        cookie: ctx.cookie,
        body: { name: "Ghost", minAmount: 10, maxAmount: 20, defaultAmount: 10 },
      }),
      { params: Promise.resolve({ id: "game_missing" }) },
    );
    expect(unknownFull.status).toBe(404);
    expect((await json(unknownFull)).error).toBe("GAME_NOT_FOUND");

    const renameTaken = await gamePatch(
      req(`/api/games/${created.id}`, {
        method: "PATCH",
        cookie: ctx.cookie,
        body: { name: "Darts", minAmount: 50, maxAmount: 150, defaultAmount: 100 },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    expect(renameTaken.status).toBe(409);
    expect((await json(renameTaken)).error).toBe("GAME_NAME_TAKEN");
  });
});

/* ── Auth routes ─────────────────────────────────────────────────────────── */

describe("Auth routes", () => {
  it("demo login sets an HttpOnly session cookie; session reads it; logout revokes it", async () => {
    const crossOrigin = await demoPost(
      req("/api/auth/demo", { method: "POST", headers: { origin: "http://evil.example", host: "localhost:3000" } }),
    );
    expect(crossOrigin.status).toBe(403);
    expect((await json(crossOrigin)).error).toBe("BAD_ORIGIN");

    const login = await demoPost(req("/api/auth/demo", { method: "POST" }));
    expect(login.status).toBe(200);
    const setCookie = login.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/^stallsync_session=/);
    expect(setCookie.toLowerCase()).toContain("httponly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie.toLowerCase()).not.toContain("secure");
    const cookie = setCookie.split(";")[0]!;
    expect(cookie.length).toBeGreaterThan("stallsync_session=".length + 20);
    expect(await json(login)).toMatchObject({ ok: true, redirect: "/pos", user: { email: OWNER_EMAIL } });

    const session = await sessionGet(req("/api/auth/session", { cookie }));
    expect(session.status).toBe(200);
    expect(session.headers.get("cache-control")).toBe("no-store");
    expect(await json(session)).toMatchObject({
      ok: true,
      user: { email: OWNER_EMAIL, name: "Panda Games HQ" },
      stall: { id: ctx.stallId, name: "Panda Games — Kaleidoscope Winter Carnival", currency: "INR" },
      expiresAt: expect.any(String),
    });

    // Forged cookies are simply unauthenticated.
    expect((await sessionGet(req("/api/auth/session", { cookie: "stallsync_session=forged" }))).status).toBe(401);
    expect((await sessionGet(req("/api/auth/session"))).status).toBe(401);

    const logout = await logoutPost(req("/api/auth/logout", { method: "POST", cookie }));
    expect(logout.status).toBe(200);
    const cleared = logout.headers.get("set-cookie") ?? "";
    expect(cleared).toContain("stallsync_session=;");
    expect(cleared).toContain("Max-Age=0");
    expect((await sessionGet(req("/api/auth/session", { cookie }))).status).toBe(401);
  });

  it("magic link signs in a new owner once, then onboarding creates a separate carnival stall", async () => {
    const badOrigin = await magicLinkPost(
      req("/api/auth/magic-link", {
        method: "POST",
        headers: { origin: "http://evil.example", host: "localhost:3000" },
        body: { email: "new@example.com" },
      }),
    );
    expect(badOrigin.status).toBe(403);

    const badEmail = await magicLinkPost(req("/api/auth/magic-link", { method: "POST", body: { email: "not-an-email" } }));
    expect(badEmail.status).toBe(400);
    expect((await json(badEmail)).error).toBe("INVALID_EMAIL");

    const linkRes = await magicLinkPost(req("/api/auth/magic-link", { method: "POST", body: { email: "NewOwner@Example.com" } }));
    expect(linkRes.status).toBe(200);
    const link = await json(linkRes);
    expect(link).toMatchObject({ ok: true, emailed: false, email: "newowner@example.com" });
    expect(link.devLink).toMatch(/^http:\/\/stallsync\.test\/api\/auth\/verify\?token=/);
    expect(typeof link.devToken).toBe("string");
    const linkUrl = new URL(link.devLink);
    expect(linkUrl.searchParams.get("token")).toBe(link.devToken);

    const verify = await verifyGet(req(`/api/auth/verify?token=${encodeURIComponent(link.devToken)}`));
    expect(verify.status).toBe(303);
    expect(verify.headers.get("location")).toBe(`${APP}/onboarding`);
    const setCookie = verify.headers.get("set-cookie") ?? "";
    const cookie = setCookie.split(";")[0]!;
    expect(cookie).toMatch(/^stallsync_session=/);
    expect(cookie.length).toBeGreaterThan("stallsync_session=".length + 20);

    // Single-use: replay lands on the error screen and never opens another session.
    const replay = await verifyGet(req(`/api/auth/verify?token=${encodeURIComponent(link.devToken)}`));
    expect(replay.status).toBe(303);
    expect(replay.headers.get("location")).toBe(`${APP}/login?error=TOKEN_USED`);
    expect(replay.headers.get("set-cookie")).toBeNull();

    const badToken = await verifyGet(req("/api/auth/verify?token=not-a-token"));
    expect(badToken.headers.get("location")).toBe(`${APP}/login?error=INVALID_TOKEN`);

    const before = await json(await sessionGet(req("/api/auth/session", { cookie })));
    expect(before).toMatchObject({ ok: true, user: { email: "newowner@example.com" }, stall: null });

    // Onboarding guards.
    const anonStall = await stallsPost(req("/api/stalls", { method: "POST", body: { name: "Ghost Stall", template: "blank" } }));
    expect(anonStall.status).toBe(401);
    const csrfStall = await stallsPost(
      req("/api/stalls", {
        method: "POST",
        cookie,
        headers: { origin: "http://evil.example", host: "localhost:3000" },
        body: { name: "Ghost Stall", template: "blank" },
      }),
    );
    expect(csrfStall.status).toBe(403);
    const tinyName = await stallsPost(req("/api/stalls", { method: "POST", cookie, body: { name: "A", template: "blank" } }));
    expect(tinyName.status).toBe(400);
    expect((await json(tinyName)).error).toBe("VALIDATION_ERROR");

    const createdRes = await stallsPost(
      req("/api/stalls", { method: "POST", cookie, body: { name: "Riverside Mela", template: "carnival", currency: "inr" } }),
    );
    expect(createdRes.status).toBe(201);
    const created = await json(createdRes);
    expect(created).toMatchObject({ ok: true, redirect: "/pos", stall: { name: "Riverside Mela", currency: "INR" } });
    expect(created.games.map((g: any) => g.name)).toEqual(["Darts", "Cards", "Squad"]);
    expect(created.stall).not.toHaveProperty("webhookSecret");
    expect(created.stall).not.toHaveProperty("webhook_secret_hash");
    expect(created.stall.webhookSecretPrefix).toMatch(/^pgw_live_/);

    const after = await json(await sessionGet(req("/api/auth/session", { cookie })));
    expect(after.stall).toMatchObject({ id: created.stall.id, name: "Riverside Mela" });

    // The new stall gets its own key and an empty ledger; the demo stall is untouched.
    const setup = await json(await setupGet(req("/api/setup", { cookie })));
    expect(setup.stall.id).toBe(created.stall.id);
    expect(setup.webhookSecret).toMatch(/^pgw_live_/);
    expect(setup.webhookSecret).not.toBe(ctx.secret);
    expect(setup.magicLinkEmailConfigured).toBe(false);

    const dash = await json(await dashboardGet(req("/api/dashboard", { cookie })));
    expect(dash.stall.id).toBe(created.stall.id);
    expect(dash.transactions).toEqual([]);
    expect(dash.summary).toMatchObject({ totalPaidSales: 0, totalRevenue: 0, totalPayouts: 0 });

    // New key works for the new stall only.
    const newStallSale = await txPost(
      req("/api/transactions", {
        method: "POST",
        headers: secretHeaders(setup.webhookSecret),
        body: { clientRequestId: rid("riverside"), gameId: created.games[0].id, mode: "CASH", amount: 50 },
      }),
    );
    expect(newStallSale.status).toBe(201);
    const demoDash = await json(await dashboardGet(req("/api/dashboard", { cookie: ctx.cookie })));
    expect(demoDash.transactions).toEqual([]);
  });
});

/* ── Multi-tenant isolation ──────────────────────────────────────────────── */

describe("Tenant isolation", () => {
  it("keeps stalls isolated across reads, writes, exports, logs and configuration", async () => {
    const now = new Date().toISOString();
    const userB = generateId("usr");
    await ctx.appDb.db
      .insertInto("users")
      .values({ id: userB, email: "owner-b@tenant.local", name: "Tenant B", created_at: now })
      .execute();
    const { stall: stallB } = await createStall(ctx.appDb, {
      ownerUserId: userB,
      name: "Tenant B Carnival",
      template: "carnival",
      webhookSecret: TENANT_B_SECRET,
    });
    const gamesB = await listGames(ctx.appDb, stallB.id, true);
    const dartsB = gamesB.find((g) => g.name === "Darts")!;
    const sessionB = await createSession(ctx.appDb, userB, stallB.id);
    const cookieB = `stallsync_session=${sessionB.token}`;
    const headersB = secretHeaders(TENANT_B_SECRET);

    // Tenant B records a cash sale, an auto-UPI credit and a payout.
    const saleRes = await txPost(
      req("/api/transactions", {
        method: "POST",
        headers: headersB,
        body: { clientRequestId: rid("b-sale"), gameId: dartsB.id, mode: "CASH", amount: 100, payer: "B Customer" },
      }),
    );
    expect(saleRes.status).toBe(201);
    const txSaleB = (await json(saleRes)).transaction;

    const hookRes = await webhookPost(
      req("/api/webhooks/upi", {
        method: "POST",
        body: { secret: TENANT_B_SECRET, title: "Google Pay", text: "B Customer paid you ₹50 · UPI Ref No 005500110099", source: "macrodroid" },
      }),
    );
    expect(hookRes.status).toBe(201);
    const txHookB = (await json(hookRes)).transaction;

    const payRes = await payoutsPost(
      req("/api/payouts", {
        method: "POST",
        headers: headersB,
        body: { clientRequestId: rid("b-payout"), gameId: dartsB.id, amount: 75, payer: "B Winner" },
      }),
    );
    expect(payRes.status).toBe(201);
    const txPayB = (await json(payRes)).transaction;

    // Tenant A still sees an empty ledger everywhere it reads.
    const dashA = await json(await dashboardGet(req("/api/dashboard?includeVoided=true", { cookie: ctx.cookie })));
    expect(dashA.stall.id).toBe(ctx.stallId);
    expect(dashA.transactions).toEqual([]);
    expect(dashA.summary).toMatchObject({ totalPaidSales: 0, totalRevenue: 0, totalPayouts: 0, netProfit: 0, voidedCount: 0 });

    const csvA = await csvGet(req("/api/export/csv?includeVoided=true", { cookie: ctx.cookie }));
    expect(csvA.headers.get("x-stallsync-rows")).toBe("0");
    expect(csvLines(await csvA.text())).toHaveLength(1);

    const logsA = await json(await logsGet(req("/api/logs", { cookie: ctx.cookie })));
    expect(logsA.logs).toEqual([]);
    expect(logsA.stats.total).toBe(0);

    // Tenant A cannot mutate tenant B's records even when it knows the ids.
    const voidCross = await voidPost(
      req(`/api/transactions/${txSaleB.txId}/void`, { method: "POST", cookie: ctx.cookie, body: { reason: "cross-tenant attempt" } }),
      { params: Promise.resolve({ txId: txSaleB.txId }) },
    );
    expect(voidCross.status).toBe(404);
    expect((await json(voidCross)).error).toBe("TRANSACTION_NOT_FOUND");

    const voidCrossSecret = await voidPost(
      req(`/api/transactions/${txPayB.txId}/void`, { method: "POST", headers: secretHeaders(), body: { reason: "nope" } }),
      { params: Promise.resolve({ txId: txPayB.txId }) },
    );
    expect(voidCrossSecret.status).toBe(404);

    const assignCross = await assignGamePatch(
      req(`/api/transactions/${txHookB.txId}/assign-game`, { method: "PATCH", cookie: ctx.cookie, body: { gameId: ctx.darts.id } }),
      { params: Promise.resolve({ txId: txHookB.txId }) },
    );
    expect(assignCross.status).toBe(404);
    expect((await json(assignCross)).error).toBe("TRANSACTION_NOT_FOUND");

    // A's secret cannot sell against B's game id, and B's secret cannot sell against A's.
    const crossSale = await txPost(
      req("/api/transactions", {
        method: "POST",
        headers: secretHeaders(),
        body: { clientRequestId: rid("cross-sale"), gameId: dartsB.id, mode: "CASH", amount: 100 },
      }),
    );
    expect(crossSale.status).toBe(400);
    expect((await json(crossSale)).error).toBe("INVALID_GAME");

    // Tenant A's session cannot edit, toggle or rename tenant B's configuration.
    for (const body of [
      { name: "Hijacked", minAmount: 1, maxAmount: 2, defaultAmount: 1 },
      { active: false },
    ]) {
      const res = await gamePatch(req(`/api/games/${dartsB.id}`, { method: "PATCH", cookie: ctx.cookie, body }), {
        params: Promise.resolve({ id: dartsB.id }),
      });
      expect(res.status).toBe(404);
      expect((await json(res)).error).toBe("GAME_NOT_FOUND");
    }

    const renameA = await stallPatch(req("/api/stall", { method: "PATCH", cookie: ctx.cookie, body: { name: "Panda Games — Renamed" } }));
    expect(renameA.status).toBe(200);
    const stallBRow = await ctx.appDb.db.selectFrom("stalls").selectAll().where("id", "=", stallB.id).executeTakeFirstOrThrow();
    expect(stallBRow.name).toBe("Tenant B Carnival");
    expect(stallBRow.webhook_secret_prefix).toBe(TENANT_B_SECRET.slice(0, 14));

    // Tenant B's rows are untouched and its own dashboard/export/logs reflect only its data.
    const saleRowB = await ctx.appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txSaleB.txId).executeTakeFirstOrThrow();
    expect(saleRowB.status).toBe("ACTIVE");
    const payRowB = await ctx.appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txPayB.txId).executeTakeFirstOrThrow();
    expect(payRowB.status).toBe("ACTIVE");
    const hookRowB = await ctx.appDb.db.selectFrom("transactions").selectAll().where("tx_id", "=", txHookB.txId).executeTakeFirstOrThrow();
    expect(hookRowB.game_name).toBe("Unassigned");
    const gameBRow = await ctx.appDb.db.selectFrom("games").selectAll().where("id", "=", dartsB.id).executeTakeFirstOrThrow();
    expect(gameBRow.name).toBe("Darts");
    expect(Boolean(gameBRow.active)).toBe(true);
    expect(gameBRow.stall_id).toBe(stallB.id);

    const dashB = await json(await dashboardGet(req("/api/dashboard", { cookie: cookieB })));
    expect(dashB.stall.id).toBe(stallB.id);
    expect(dashB.summary).toMatchObject({
      totalPaidSales: 2,
      totalRevenue: 150,
      cashRevenue: 100,
      upiAutoRevenue: 50,
      totalPayouts: 75,
      netProfit: 75,
      voidedCount: 0,
    });
    expect(dashB.transactions).toHaveLength(3);

    const csvB = await csvGet(req("/api/export/csv", { cookie: cookieB }));
    expect(csvB.headers.get("x-stallsync-rows")).toBe("3");
    const csvBText = await csvB.text();
    expect(csvBText).toContain(txSaleB.txId);
    expect(csvBText).not.toContain(txHookB.clientRequestId ?? "__none__");

    const logsB = await json(await logsGet(req("/api/logs", { headers: headersB })));
    expect(logsB.stats).toMatchObject({ total: 1, accepted: 1, ignored: 0, rejected: 0 });
    expect(logsB.logs[0]).toMatchObject({ parsedUtr: "005500110099", parsedAmount: 50, txId: txHookB.txId });

    // A's new manual sales never leak into B either.
    const saleA = await txPost(
      req("/api/transactions", {
        method: "POST",
        cookie: ctx.cookie,
        body: { clientRequestId: rid("a-sale"), gameId: ctx.darts.id, mode: "CASH", amount: 60 },
      }),
    );
    expect(saleA.status).toBe(201);
    const dashBAfter = await json(await dashboardGet(req("/api/dashboard", { cookie: cookieB })));
    expect(dashBAfter.summary.totalPaidSales).toBe(2);
    expect(dashBAfter.summary.totalRevenue).toBe(150);
    expect(dashBAfter.transactions.map((t: any) => t.txId)).not.toContain((await json(saleA)).transaction.txId);
  });
});
