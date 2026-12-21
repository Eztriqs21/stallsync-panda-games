import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { setGameActive, updateGame } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PATCH /api/games/:id — full game update, or `{ active: boolean }` toggle only. */
export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { sessionOnly: true });
    const keys = Object.keys(body);
    if (keys.length === 1 && keys[0] === "active" && typeof body.active === "boolean") {
      const game = await setGameActive(appDb, auth.stall.id, id, body.active);
      return NextResponse.json({ ok: true, game }, { headers: { "Cache-Control": "no-store" } });
    }
    const game = await updateGame(appDb, auth.stall.id, id, body);
    return NextResponse.json({ ok: true, game }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}
