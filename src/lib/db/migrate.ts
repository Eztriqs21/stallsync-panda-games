import { sql } from "kysely";
import type { Db } from "./types";

export type Dialect = "sqlite" | "postgres";

export interface AppDb {
  db: Db;
  dialect: Dialect;
  close: () => Promise<void>;
}

function sqliteStatements(): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS stalls (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      currency TEXT NOT NULL DEFAULT 'INR',
      webhook_secret_hash TEXT NOT NULL UNIQUE,
      webhook_secret_prefix TEXT NOT NULL,
      webhook_secret_enc TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      rules_text TEXT NOT NULL DEFAULT '',
      min_amount INTEGER NOT NULL CHECK (min_amount >= 1),
      max_amount INTEGER NOT NULL CHECK (max_amount >= min_amount),
      default_amount INTEGER NOT NULL CHECK (default_amount >= min_amount AND default_amount <= max_amount),
      is_squad_bundle INTEGER NOT NULL DEFAULT 0,
      bundle_count INTEGER NOT NULL DEFAULT 1 CHECK (bundle_count >= 1 AND bundle_count <= 10),
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS games_stall_name_unique ON games (stall_id, name)`,
    `CREATE INDEX IF NOT EXISTS games_stall_active_idx ON games (stall_id, active, sort_order)`,
    `CREATE TABLE IF NOT EXISTS game_variants (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      selectable INTEGER NOT NULL DEFAULT 1,
      min_amount INTEGER NOT NULL CHECK (min_amount >= 1),
      max_amount INTEGER NOT NULL CHECK (max_amount >= min_amount),
      fixed_amount INTEGER,
      multiplier DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (multiplier > 0),
      payout_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS game_variants_game_idx ON game_variants (game_id, active, sort_order)`,
    `CREATE TABLE IF NOT EXISTS raw_webhook_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stall_id TEXT REFERENCES stalls(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('ACCEPTED','DUPLICATE','IGNORED','REJECTED','ERROR')),
      reason TEXT NOT NULL,
      source TEXT,
      raw_title TEXT,
      raw_text TEXT,
      parsed_amount NUMERIC(10,2),
      parsed_utr TEXT,
      parsed_payer TEXT,
      tx_id TEXT,
      request_id TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS logs_stall_created_idx ON raw_webhook_logs (stall_id, created_at DESC, id DESC)`,
    `CREATE INDEX IF NOT EXISTS logs_outcome_idx ON raw_webhook_logs (stall_id, outcome)`,
    `CREATE TABLE IF NOT EXISTS transactions (
      tx_id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('SALE','FREE_COUPON','PAYOUT')),
      mode TEXT NOT NULL CHECK (mode IN ('UPI_AUTO','UPI_MANUAL','CASH','FREE')),
      game_id TEXT REFERENCES games(id) ON DELETE SET NULL,
      game_name TEXT NOT NULL DEFAULT 'Unassigned',
      variant_id TEXT REFERENCES game_variants(id) ON DELETE SET NULL,
      variant_name TEXT,
      amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0 AND amount <= 50000),
      payer TEXT NOT NULL DEFAULT '',
      utr TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','VOIDED')),
      void_reason TEXT,
      voided_at TEXT,
      fingerprint TEXT NOT NULL,
      client_request_id TEXT,
      note TEXT NOT NULL DEFAULT '',
      raw_log_id INTEGER,
      created_by TEXT
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS transactions_active_utr_unique
      ON transactions (stall_id, utr) WHERE status = 'ACTIVE' AND utr IS NOT NULL AND utr <> ''`,
    `CREATE UNIQUE INDEX IF NOT EXISTS transactions_client_request_unique
      ON transactions (stall_id, client_request_id) WHERE client_request_id IS NOT NULL AND client_request_id <> ''`,
    `CREATE INDEX IF NOT EXISTS transactions_stall_created_idx ON transactions (stall_id, created_at DESC, tx_id DESC)`,
    `CREATE INDEX IF NOT EXISTS transactions_stall_status_idx ON transactions (stall_id, status, type)`,
    `CREATE INDEX IF NOT EXISTS transactions_fingerprint_idx ON transactions (stall_id, fingerprint, status, created_at)`,
    `CREATE INDEX IF NOT EXISTS transactions_utr_idx ON transactions (stall_id, utr)`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stall_id TEXT REFERENCES stalls(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS magic_links (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      tx_id TEXT,
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS audit_stall_created_idx ON audit_events (stall_id, created_at DESC, id DESC)`,
  ];
}

function postgresStatements(): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS stalls (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      currency TEXT NOT NULL DEFAULT 'INR',
      webhook_secret_hash TEXT NOT NULL UNIQUE,
      webhook_secret_prefix TEXT NOT NULL,
      webhook_secret_enc TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      rules_text TEXT NOT NULL DEFAULT '',
      min_amount INTEGER NOT NULL CHECK (min_amount >= 1),
      max_amount INTEGER NOT NULL CHECK (max_amount >= min_amount),
      default_amount INTEGER NOT NULL CHECK (default_amount >= min_amount AND default_amount <= max_amount),
      is_squad_bundle BOOLEAN NOT NULL DEFAULT FALSE,
      bundle_count INTEGER NOT NULL DEFAULT 1 CHECK (bundle_count >= 1 AND bundle_count <= 10),
      sort_order INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS games_stall_name_unique ON games (stall_id, name)`,
    `CREATE INDEX IF NOT EXISTS games_stall_active_idx ON games (stall_id, active, sort_order)`,
    `CREATE TABLE IF NOT EXISTS game_variants (
      id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      selectable BOOLEAN NOT NULL DEFAULT TRUE,
      min_amount INTEGER NOT NULL CHECK (min_amount >= 1),
      max_amount INTEGER NOT NULL CHECK (max_amount >= min_amount),
      fixed_amount INTEGER,
      multiplier DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (multiplier > 0),
      payout_note TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS game_variants_game_idx ON game_variants (game_id, active, sort_order)`,
    `CREATE TABLE IF NOT EXISTS raw_webhook_logs (
      id BIGSERIAL PRIMARY KEY,
      stall_id TEXT REFERENCES stalls(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('ACCEPTED','DUPLICATE','IGNORED','REJECTED','ERROR')),
      reason TEXT NOT NULL,
      source TEXT,
      raw_title TEXT,
      raw_text TEXT,
      parsed_amount NUMERIC(10,2),
      parsed_utr TEXT,
      parsed_payer TEXT,
      tx_id TEXT,
      request_id TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS logs_stall_created_idx ON raw_webhook_logs (stall_id, created_at DESC, id DESC)`,
    `CREATE INDEX IF NOT EXISTS logs_outcome_idx ON raw_webhook_logs (stall_id, outcome)`,
    `CREATE TABLE IF NOT EXISTS transactions (
      tx_id TEXT PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('SALE','FREE_COUPON','PAYOUT')),
      mode TEXT NOT NULL CHECK (mode IN ('UPI_AUTO','UPI_MANUAL','CASH','FREE')),
      game_id TEXT REFERENCES games(id) ON DELETE SET NULL,
      game_name TEXT NOT NULL DEFAULT 'Unassigned',
      variant_id TEXT REFERENCES game_variants(id) ON DELETE SET NULL,
      variant_name TEXT,
      amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0 AND amount <= 50000),
      payer TEXT NOT NULL DEFAULT '',
      utr TEXT,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','VOIDED')),
      void_reason TEXT,
      voided_at TEXT,
      fingerprint TEXT NOT NULL,
      client_request_id TEXT,
      note TEXT NOT NULL DEFAULT '',
      raw_log_id BIGINT,
      created_by TEXT
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS transactions_active_utr_unique
      ON transactions (stall_id, utr) WHERE status = 'ACTIVE' AND utr IS NOT NULL AND utr <> ''`,
    `CREATE UNIQUE INDEX IF NOT EXISTS transactions_client_request_unique
      ON transactions (stall_id, client_request_id) WHERE client_request_id IS NOT NULL AND client_request_id <> ''`,
    `CREATE INDEX IF NOT EXISTS transactions_stall_created_idx ON transactions (stall_id, created_at DESC, tx_id DESC)`,
    `CREATE INDEX IF NOT EXISTS transactions_stall_status_idx ON transactions (stall_id, status, type)`,
    `CREATE INDEX IF NOT EXISTS transactions_fingerprint_idx ON transactions (stall_id, fingerprint, status, created_at)`,
    `CREATE INDEX IF NOT EXISTS transactions_utr_idx ON transactions (stall_id, utr)`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      stall_id TEXT REFERENCES stalls(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS magic_links (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS audit_events (
      id BIGSERIAL PRIMARY KEY,
      stall_id TEXT NOT NULL REFERENCES stalls(id) ON DELETE CASCADE,
      tx_id TEXT,
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS audit_stall_created_idx ON audit_events (stall_id, created_at DESC, id DESC)`,
  ];
}

/** Idempotent migration runner (safe to call on every cold start). */
export async function runMigrations(appDb: AppDb): Promise<void> {
  const statements = appDb.dialect === "postgres" ? postgresStatements() : sqliteStatements();
  for (const statement of statements) {
    await sql.raw(statement).execute(appDb.db);
  }
}
