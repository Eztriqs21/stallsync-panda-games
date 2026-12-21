import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { listWebhookLogs } from "@/services/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/logs?limit=&outcome= */
export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { allowSecret: true });
    const params = req.nextUrl.searchParams;
    const { logs, stats } = await listWebhookLogs(appDb, auth.stall.id, {
      limit: params.get("limit") ? Number(params.get("limit")) : 200,
      outcome: params.get("outcome"),
    });
    return NextResponse.json(
      { ok: true, logs, stats, generatedAt: new Date().toISOString() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
