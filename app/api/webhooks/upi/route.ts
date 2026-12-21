import { NextResponse, type NextRequest } from "next/server";
import { getAppDb } from "@/lib/db";
import { extractSecretFromHeaders } from "@/services/auth";
import { processUpiWebhook, webhookErrorResponse } from "@/services/webhooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * MacroDroid / UPI notification webhook.
 * Accepts application/json or text/plain (CORS-safe for browser simulators).
 * Secret may be in the JSON body (`secret`) or the x-webhook-secret / Bearer header.
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const appDb = await getAppDb();
    const result = await processUpiWebhook(appDb, {
      rawBody,
      headerSecret: extractSecretFromHeaders(req),
    });
    return NextResponse.json(result.body, {
      status: result.status,
      headers: { "Cache-Control": "no-store", ...(result.headers ?? {}) },
    });
  } catch (error) {
    const result = webhookErrorResponse(error);
    return NextResponse.json(result.body, { status: result.status });
  }
}

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      endpoint: "UPI webhook",
      method: "POST",
      contentType: "application/json or text/plain",
      sample: {
        secret: "<STALL_WEBHOOK_SECRET>",
        title: "{not_title}",
        text: "{not_text}",
        source: "macrodroid",
      },
    },
    { status: 200 },
  );
}
