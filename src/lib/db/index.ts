import fs from "node:fs";
import path from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { Kysely, PostgresDialect, SqliteDialect } from "kysely";
import { Pool } from "pg";
import { env } from "@/lib/env";
import type { DB } from "./types";
import type { AppDb, Dialect } from "./migrate";
import { runMigrations } from "./migrate";

export type { AppDb, Dialect } from "./migrate";

function buildAppDb(url: string): AppDb {
  if (url.startsWith("postgres://") || url.startsWith("postgresql://")) {
    const pool = new Pool({
      connectionString: url,
      max: 10,
      idleTimeoutMillis: 15_000,
      ssl: /sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
    const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
    return {
      db,
      dialect: "postgres",
      close: async () => {
        await db.destroy();
      },
    };
  }

  const filePath = url || path.join(process.cwd(), "data", "stallsync.sqlite");
  if (filePath !== ":memory:") {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const sqlite = new BetterSqlite3(filePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = new Kysely<DB>({ dialect: new SqliteDialect({ database: sqlite }) });
  return {
    db,
    dialect: "sqlite",
    close: async () => {
      await db.destroy();
    },
  };
}

/** Create an isolated database handle (used by tests and scripts). */
export async function createAppDb(url = env().databaseUrl || ":memory:", options: { migrate?: boolean } = {}): Promise<AppDb> {
  const appDb = buildAppDb(url);
  if (options.migrate !== false) {
    await runMigrations(appDb);
  }
  return appDb;
}

declare global {
  // eslint-disable-next-line no-var
  var __stallsyncDb: Promise<AppDb> | undefined;
  // eslint-disable-next-line no-var
  var __stallsyncDbUrl: string | undefined;
}

/** Singleton for the Next.js server process. */
export async function getAppDb(): Promise<AppDb> {
  const url = env().databaseUrl || path.join(process.cwd(), "data", "stallsync.sqlite");
  if (!globalThis.__stallsyncDb || globalThis.__stallsyncDbUrl !== url) {
    globalThis.__stallsyncDbUrl = url;
    globalThis.__stallsyncDb = (async () => {
      const appDb = await createAppDb(url);
      const { ensureSeeded } = await import("./seed");
      await ensureSeeded(appDb);
      return appDb;
    })();
  }
  return globalThis.__stallsyncDb;
}

export function boolParam(value: boolean, dialect: Dialect): boolean | number {
  return dialect === "postgres" ? value : value ? 1 : 0;
}

export function fromDbBool(value: boolean | number | null | undefined): boolean {
  return value === true || value === 1;
}
