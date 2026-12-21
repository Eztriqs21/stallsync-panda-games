import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, actorOf, bodySecretFrom, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { createManualTransaction } from "@/services/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/transactions — manual Cash / UPI_MANUAL sale or FREE_COUPON. */
export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { bodySecret: bodySecretFrom(body), allowSecret: true });
    const result = await createManualTransaction(appDb, auth.stall, { body, actor: actorOf(auth) });
    return NextResponse.json(
      { ok: true, idempotent: result.idempotent, transaction: result.transaction },
      { status: result.idempotent ? 200 : 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
