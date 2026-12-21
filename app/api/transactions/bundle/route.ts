import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, actorOf, bodySecretFrom, fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { createBundleTransaction, normalizeClientRequestId } from "@/services/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/transactions/bundle — atomic Squad ×N shortcut (N separate paid sales). */
export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { bodySecret: bodySecretFrom(body), allowSecret: true });
    const result = await createBundleTransaction(appDb, auth.stall, { body, actor: actorOf(auth) });
    return NextResponse.json(
      {
        ok: true,
        idempotent: result.idempotent,
        bundleId: normalizeClientRequestId(body.clientRequestId),
        total: result.total,
        count: result.transactions.length,
        transactions: result.transactions,
      },
      { status: result.idempotent ? 200 : 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
