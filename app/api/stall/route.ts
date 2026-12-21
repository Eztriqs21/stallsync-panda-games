import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { updateStallProfile } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PATCH /api/stall — rename stall or change currency (owner only). */
export async function PATCH(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { sessionOnly: true });
    const updated = await updateStallProfile(appDb, auth.stall.id, body);
    return NextResponse.json({ ok: true, stall: toStallDTO(updated) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}
