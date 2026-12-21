import type { LogOutcome, TxMode, TxStatus, TxType } from "./db/types";

export interface TransactionDTO {
  txId: string;
  createdAt: string;
  recordedAt: string;
  type: TxType;
  mode: TxMode;
  gameId: string | null;
  gameName: string;
  variantId: string | null;
  variantName: string | null;
  amount: number;
  payer: string;
  utr: string | null;
  status: TxStatus;
  voidReason: string | null;
  voidedAt: string | null;
  fingerprint: string;
  clientRequestId: string | null;
  note: string;
  rawLogId: number | null;
  createdBy: string | null;
}

export interface VariantDTO {
  id: string;
  name: string;
  selectable: boolean;
  minAmount: number;
  maxAmount: number;
  fixedAmount: number | null;
  multiplier: number;
  payoutNote: string;
  sortOrder: number;
  active: boolean;
}

export interface GameDTO {
  id: string;
  name: string;
  description: string;
  rulesText: string;
  minAmount: number;
  maxAmount: number;
  defaultAmount: number;
  isSquadBundle: boolean;
  bundleCount: number;
  sortOrder: number;
  active: boolean;
  variants: VariantDTO[];
}

export interface Summary {
  totalPaidSales: number;
  freePlaysCount: number;
  totalRevenue: number;
  cashRevenue: number;
  upiAutoRevenue: number;
  upiManualRevenue: number;
  upiRevenue: number;
  totalPayouts: number;
  netProfit: number;
  voidedCount: number;
  byGame: Record<string, { sales: number; revenue: number; payouts: number }>;
}

export interface GameSummaryRow {
  sales: number;
  revenue: number;
  payouts: number;
}

export interface RawLogDTO {
  id: number;
  createdAt: string;
  outcome: LogOutcome;
  reason: string;
  source: string | null;
  rawTitle: string | null;
  rawText: string | null;
  parsedAmount: number | null;
  parsedUtr: string | null;
  parsedPayer: string | null;
  txId: string | null;
  requestId: string | null;
}

export interface StallDTO {
  id: string;
  name: string;
  currency: string;
  createdAt: string;
  webhookSecretPrefix: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

export interface DashboardResponse {
  ok: true;
  stall: StallDTO;
  summary: Summary;
  transactions: TransactionDTO[];
  filters: { limit: number; mode: string; includeVoided: boolean };
  generatedAt: string;
}
