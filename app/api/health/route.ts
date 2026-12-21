import { sql } from "kysely";
import { NextResponse, type NextRequest } from "next/server";
import { getAppDb } from "@/lib/db";
import { env } from "@/lib/env";
import { extractSecretFromHeaders, isSecretValid } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const action = (req.nextUrl.searchParams.get("action") || "ping").toLowerCase();
  if (action !== "ping") {
    return NextResponse.json({ ok: false, error: "INVALID_ACTION", message: "Supported action: ping" }, { status: 400 });
  }

  const suppliedSecret = req.nextUrl.searchParams.get("secret") || extractSecretFromHeaders(req);
  let dbOk = false;
  let secretValid: boolean | null = null;
  try {
    const appDb = await getAppDb();
    await sql`select 1 as ok`.execute(appDb.db);
    dbOk = true;
    if (suppliedSecret) secretValid = await isSecretValid(appDb, suppliedSecret);
  } catch (error) {
    console.error("[stallsync] health check DB failure", error);
  }

  return NextResponse.json(
    {
      ok: dbOk,
      status: dbOk ? "ok" : "degraded",
      action: "ping",
      service: "stallsync",
      version: env().version,
      time: new Date().toISOString(),
      database: dbOk ? "ok" : "unavailable",
      secretValid,
    },
    { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
