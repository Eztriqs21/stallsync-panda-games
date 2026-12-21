import { NextResponse, type NextRequest } from "next/server";
import { authenticateApi, fail } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { buildAppOrigin } from "@/services/auth";
import { readStallSecret, regenerateStallSecret } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function setupPayload(req: NextRequest, stall: Awaited<ReturnType<typeof authenticateApi>>["stall"], secret: string) {
  const origin = buildAppOrigin(req);
  const webhookUrl = `${origin}/api/webhooks/upi`;
  const template = `{
  "secret": "${secret}",
  "title": "{not_title}",
  "text": "{not_text}",
  "source": "macrodroid"
}`;
  return {
    stall: toStallDTO(stall),
    webhookUrl,
    webhookSecret: secret,
    webhookSecretPrefix: stall.webhook_secret_prefix,
    macroDroidTemplate: template,
    curlExample: `curl -X POST "${webhookUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '${template.replace(/\n\s*/g, " ")}'`,
    magicLinkEmailConfigured: Boolean(process.env.RESEND_API_KEY),
  };
}

/** GET /api/setup — owner session only (contains the retrievable webhook key). */
export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { sessionOnly: true });
    const secret = readStallSecret(auth.stall);
    return NextResponse.json({ ok: true, ...setupPayload(req, auth.stall, secret) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}

/** POST /api/setup — rotate/regenerate the webhook secret. Old key stops working immediately. */
export async function POST(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const auth = await authenticateApi(req, appDb, { sessionOnly: true });
    const secret = await regenerateStallSecret(appDb, auth.stall);
    const fresh = await appDb.db.selectFrom("stalls").selectAll().where("id", "=", auth.stall.id).executeTakeFirstOrThrow();
    return NextResponse.json({ ok: true, regenerated: true, ...setupPayload(req, fresh, secret) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error);
  }
}
