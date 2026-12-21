import type { ColumnType, Generated, Kysely } from "kysely";

/** NUMERIC(10,2) is returned as string by pg and number by SQLite. */
export type Money = string | number;

export interface UserTable {
  id: string;
  email: string;
  name: string | null;
  created_at: string;
}

export interface StallTable {
  id: string;
  owner_user_id: string;
  name: string;
  slug: string;
  currency: string;
  webhook_secret_hash: string;
  webhook_secret_prefix: string;
  webhook_secret_enc: string;
  created_at: string;
}

export interface GameTable {
  id: string;
  stall_id: string;
  name: string;
  description: string;
  rules_text: string;
  min_amount: number;
  max_amount: number;
  default_amount: number;
  is_squad_bundle: boolean | number;
  bundle_count: number;
  sort_order: number;
  active: boolean | number;
  created_at: string;
  updated_at: string;
}

export interface GameVariantTable {
  id: string;
  stall_id: string;
  game_id: string;
  name: string;
  selectable: boolean | number;
  min_amount: number;
  max_amount: number;
  fixed_amount: number | null;
  multiplier: number;
  payout_note: string;
  sort_order: number;
  active: boolean | number;
  created_at: string;
}

export type TxType = "SALE" | "FREE_COUPON" | "PAYOUT";
export type TxMode = "UPI_AUTO" | "UPI_MANUAL" | "CASH" | "FREE";
export type TxStatus = "ACTIVE" | "VOIDED";
export type LogOutcome = "ACCEPTED" | "DUPLICATE" | "IGNORED" | "REJECTED" | "ERROR";

export interface TransactionTable {
  tx_id: string;
  stall_id: string;
  created_at: string;
  recorded_at: string;
  type: TxType;
  mode: TxMode;
  game_id: string | null;
  game_name: string;
  variant_id: string | null;
  variant_name: string | null;
  amount: Money;
  payer: string;
  utr: string | null;
  status: TxStatus;
  void_reason: string | null;
  voided_at: string | null;
  fingerprint: string;
  client_request_id: string | null;
  note: string;
  raw_log_id: number | null;
  created_by: string | null;
}

export interface RawWebhookLogTable {
  id: number;
  stall_id: string | null;
  created_at: string;
  outcome: LogOutcome;
  reason: string;
  source: string | null;
  raw_title: string | null;
  raw_text: string | null;
  parsed_amount: Money | null;
  parsed_utr: string | null;
  parsed_payer: string | null;
  tx_id: string | null;
  request_id: string | null;
}

export interface SessionTable {
  token_hash: string;
  user_id: string;
  stall_id: string | null;
  created_at: string;
  expires_at: string;
}

export interface MagicLinkTable {
  token_hash: string;
  email: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
}

export interface AuditEventTable {
  id: number;
  stall_id: string;
  tx_id: string | null;
  action: string;
  detail: string;
  created_at: string;
}

export interface DB {
  users: UserTable;
  stalls: StallTable;
  games: GameTable;
  game_variants: GameVariantTable;
  transactions: TransactionTable;
  raw_webhook_logs: RawWebhookLogTable & { id: Generated<number> };
  sessions: SessionTable;
  magic_links: MagicLinkTable;
  audit_events: AuditEventTable & { id: Generated<number> };
}

export type Db = Kysely<DB>;
