import { describe, expect, it } from "vitest";
import { formatPaise, parseAmountToPaise, paiseToRupees, toPaise } from "@/lib/money";
import { computeSummary, type SummaryRow } from "@/lib/summary";

describe("money validation & rounding", () => {
  it("parses valid rupee numbers and strings", () => {
    expect(parseAmountToPaise(50)).toEqual({ ok: true, paise: 5000 });
    expect(parseAmountToPaise("50")).toEqual({ ok: true, paise: 5000 });
    expect(parseAmountToPaise(" 120.5 ")).toEqual({ ok: true, paise: 12050 });
    expect(parseAmountToPaise(49.999)).toEqual({ ok: true, paise: 5000 });
    expect(parseAmountToPaise("1.005")).toEqual({ ok: true, paise: 101 });
    expect(parseAmountToPaise(50000)).toEqual({ ok: true, paise: 5_000_000 });
    expect(parseAmountToPaise(1)).toEqual({ ok: true, paise: 100 });
  });

  it("rejects negative numbers, negative strings, NaN, zero and out-of-range values", () => {
    expect(parseAmountToPaise(-50)).toMatchObject({ ok: false, error: "NEGATIVE_AMOUNT" });
    expect(parseAmountToPaise("-50")).toMatchObject({ ok: false, error: "NEGATIVE_AMOUNT" });
    expect(parseAmountToPaise("-0.01")).toMatchObject({ ok: false, error: "NEGATIVE_AMOUNT" });
    expect(parseAmountToPaise(Number.NaN)).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise("NaN")).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise(Infinity)).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise("50abc")).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise("")).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise(null)).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise(true)).toMatchObject({ ok: false, error: "INVALID_AMOUNT" });
    expect(parseAmountToPaise(0)).toMatchObject({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    expect(parseAmountToPaise("0.00")).toMatchObject({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    expect(parseAmountToPaise(0.004)).toMatchObject({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    expect(parseAmountToPaise(50000.01)).toMatchObject({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
    expect(parseAmountToPaise("50000.005")).toMatchObject({ ok: false, error: "AMOUNT_OUT_OF_RANGE" });
  });

  it("formats paise without floating point drift", () => {
    expect(formatPaise(5000)).toBe("50.00");
    expect(formatPaise(12050)).toBe("120.50");
    expect(formatPaise(-18000)).toBe("-180.00");
    expect(paiseToRupees(125050)).toBe(1250.5);
    expect(toPaise("1,250.50".replace(/,/g, ""))).toBe(125050);
    expect(toPaise(50)).toBe(5000);
    expect(toPaise("0012.34")).toBe(1234);
    expect(toPaise(null)).toBe(0);
  });
});

describe("computeSummary — exact server-side math", () => {
  const rows: SummaryRow[] = [
    { type: "SALE", mode: "CASH", status: "ACTIVE", game_name: "Darts", amount: "100.00" },
    { type: "SALE", mode: "CASH", status: "ACTIVE", game_name: "Darts", amount: "50.00" },
    { type: "SALE", mode: "UPI_AUTO", status: "ACTIVE", game_name: "Unassigned", amount: "150.00" },
    { type: "SALE", mode: "UPI_AUTO", status: "ACTIVE", game_name: "Cards", amount: 120 },
    { type: "SALE", mode: "UPI_MANUAL", status: "ACTIVE", game_name: "Cards", amount: "100.50" },
    { type: "SALE", mode: "CASH", status: "ACTIVE", game_name: "Squad", amount: "40.00" },
    { type: "SALE", mode: "CASH", status: "ACTIVE", game_name: "Squad", amount: "40.00" },
    { type: "SALE", mode: "UPI_MANUAL", status: "ACTIVE", game_name: "Squad", amount: "40.00" },
    { type: "FREE_COUPON", mode: "FREE", status: "ACTIVE", game_name: "Darts", amount: "0.00" },
    { type: "FREE_COUPON", mode: "FREE", status: "ACTIVE", game_name: "Cards", amount: "0.00" },
    { type: "PAYOUT", mode: "CASH", status: "ACTIVE", game_name: "Darts", amount: "120.00" },
    { type: "PAYOUT", mode: "CASH", status: "ACTIVE", game_name: "Cards", amount: "300.00" },
    { type: "PAYOUT", mode: "UPI_MANUAL", status: "ACTIVE", game_name: "Squad", amount: "180.00" },
    // Everything below is VOIDED and must not affect totals except voidedCount:
    { type: "SALE", mode: "CASH", status: "VOIDED", game_name: "Darts", amount: "9999.00" },
    { type: "SALE", mode: "UPI_AUTO", status: "VOIDED", game_name: "Unassigned", amount: "500.00" },
    { type: "PAYOUT", mode: "CASH", status: "VOIDED", game_name: "Cards", amount: "999.00" },
    { type: "FREE_COUPON", mode: "FREE", status: "VOIDED", game_name: "Darts", amount: "0.00" },
  ];

  const summary = computeSummary(rows, ["Darts", "Cards", "Squad"]);

  it("counts active SALE rows only for totalPaidSales (free coupons excluded)", () => {
    expect(summary.totalPaidSales).toBe(8);
    expect(summary.freePlaysCount).toBe(2);
    expect(summary.voidedCount).toBe(4);
  });

  it("computes revenue by mode and UPI total", () => {
    expect(summary.cashRevenue).toBe(230); // 100 + 50 + 40 + 40
    expect(summary.upiAutoRevenue).toBe(270); // 150 + 120
    expect(summary.upiManualRevenue).toBe(140.5); // 100.50 + 40 + 40
    expect(summary.upiRevenue).toBe(410.5);
    expect(summary.totalRevenue).toBe(640.5);
  });

  it("computes payouts, net profit, and ignores voided rows", () => {
    expect(summary.totalPayouts).toBe(600); // 120 + 300 + 180
    expect(summary.netProfit).toBe(40.5);
  });

  it("groups byGame with exact schema { sales, revenue, payouts }", () => {
    expect(summary.byGame.Darts).toEqual({ sales: 2, revenue: 150, payouts: 120 });
    expect(summary.byGame.Cards).toEqual({ sales: 2, revenue: 220.5, payouts: 300 });
    expect(summary.byGame.Squad).toEqual({ sales: 3, revenue: 120, payouts: 180 });
    expect(summary.byGame.Unassigned).toEqual({ sales: 1, revenue: 150, payouts: 0 });
  });

  it("handles an empty ledger and preserves configured game keys", () => {
    const empty = computeSummary([], ["Darts", "Cards"]);
    expect(empty).toMatchObject({
      totalPaidSales: 0,
      freePlaysCount: 0,
      totalRevenue: 0,
      cashRevenue: 0,
      upiAutoRevenue: 0,
      upiManualRevenue: 0,
      upiRevenue: 0,
      totalPayouts: 0,
      netProfit: 0,
      voidedCount: 0,
    });
    expect(empty.byGame).toEqual({
      Darts: { sales: 0, revenue: 0, payouts: 0 },
      Cards: { sales: 0, revenue: 0, payouts: 0 },
      Unassigned: { sales: 0, revenue: 0, payouts: 0 },
    });
  });
});
