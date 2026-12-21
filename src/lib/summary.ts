import { paiseToRupees, toPaise } from "./money";
import type { GameSummaryRow, Summary } from "./types";

export interface SummaryRow {
  type: string;
  mode: string;
  status: string;
  game_name: string;
  amount: string | number;
}

/**
 * Single source of truth for all money math. Operates on integer paise to avoid
 * floating point drift, then converts to rupee numbers at the boundary.
 *
 * Rules:
 *  - VOIDED rows are excluded from every total and only counted in voidedCount.
 *  - FREE_COUPON rows count as free plays only (₹0 revenue, not paid sales).
 *  - totalPaidSales = active SALE rows (Cash + UPI Auto + UPI Manual).
 *  - PAYOUT rows are never treated as revenue.
 */
export function computeSummary(rows: SummaryRow[], gameNames: string[] = []): Summary {
  let totalPaidSales = 0;
  let freePlaysCount = 0;
  let revenuePaise = 0;
  let cashPaise = 0;
  let upiAutoPaise = 0;
  let upiManualPaise = 0;
  let payoutsPaise = 0;
  let voidedCount = 0;

  const byGamePaise = new Map<string, { sales: number; revenue: number; payouts: number }>();
  const ensureGame = (name: string) => {
    let entry = byGamePaise.get(name);
    if (!entry) {
      entry = { sales: 0, revenue: 0, payouts: 0 };
      byGamePaise.set(name, entry);
    }
    return entry;
  };

  // Keep configured games first (stable order), then Unassigned, then any historical names.
  for (const name of gameNames) ensureGame(name);
  ensureGame("Unassigned");

  for (const row of rows) {
    if (row.status === "VOIDED") {
      voidedCount += 1;
      continue;
    }
    if (row.status !== "ACTIVE") continue;

    const paise = toPaise(row.amount);
    const game = ensureGame(row.game_name || "Unassigned");

    if (row.type === "SALE") {
      totalPaidSales += 1;
      revenuePaise += paise;
      game.sales += 1;
      game.revenue += paise;
      if (row.mode === "CASH") cashPaise += paise;
      else if (row.mode === "UPI_AUTO") upiAutoPaise += paise;
      else if (row.mode === "UPI_MANUAL") upiManualPaise += paise;
    } else if (row.type === "FREE_COUPON") {
      freePlaysCount += 1;
      // FREE_COUPON has ₹0 revenue and is deliberately not counted as a paid sale.
    } else if (row.type === "PAYOUT") {
      payoutsPaise += paise;
      game.payouts += paise;
    }
  }

  const byGame: Record<string, GameSummaryRow> = {};
  for (const [name, entry] of byGamePaise) {
    byGame[name] = {
      sales: entry.sales,
      revenue: paiseToRupees(entry.revenue),
      payouts: paiseToRupees(entry.payouts),
    };
  }

  const upiPaise = upiAutoPaise + upiManualPaise;
  return {
    totalPaidSales,
    freePlaysCount,
    totalRevenue: paiseToRupees(revenuePaise),
    cashRevenue: paiseToRupees(cashPaise),
    upiAutoRevenue: paiseToRupees(upiAutoPaise),
    upiManualRevenue: paiseToRupees(upiManualPaise),
    upiRevenue: paiseToRupees(upiPaise),
    totalPayouts: paiseToRupees(payoutsPaise),
    netProfit: paiseToRupees(revenuePaise - payoutsPaise),
    voidedCount,
    byGame,
  };
}
