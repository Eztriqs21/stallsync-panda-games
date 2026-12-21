import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, actorOf, bodySecretFrom, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { voidTransaction } from "@/services/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/transactions/:txId/void — soft void only (never deletes). */
export async function POST(req: NextRequest, context: { params: Promise<{ txId: string }> }) {
  try {
    const { txId } = await context.params;
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { bodySecret: bodySecretFrom(body), allowSecret: true });
    const result = await voidTransaction(appDb, auth.stall, txId, body, actorOf(auth));
    return NextResponse.json(
      { ok: true, alreadyVoided: result.alreadyVoided, transaction: result.transaction },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
