import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { createGame, listGames } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { allowSecret: true });
    const includeInactive = req.nextUrl.searchParams.get("includeInactive") === "true";
    const games = await listGames(appDb, auth.stall.id, includeInactive);
    return NextResponse.json({ ok: true, games }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/** Only an owner session can change game configuration; API keys are for selling. */
export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { sessionOnly: true });
    const game = await createGame(appDb, auth.stall.id, body);
    return NextResponse.json({ ok: true, game }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}
