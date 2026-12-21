import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail, stallJson } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { getDashboard } from "@/services/transactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/dashboard?limit=&mode=&includeVoided= */
export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { allowSecret: true });
    const params = req.nextUrl.searchParams;
    const includeVoidedParam = params.get("includeVoided");
    const data = await getDashboard(appDb, auth.stall, {
      limit: params.get("limit") ? Number(params.get("limit")) : undefined,
      mode: params.get("mode"),
      includeVoided: includeVoidedParam === "true" || includeVoidedParam === "1",
    });
    return NextResponse.json(
      {
        ok: true,
        stall: stallJson(auth.stall),
        summary: data.summary,
        transactions: data.transactions,
        filters: data.filters,
        generatedAt: data.generatedAt,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
