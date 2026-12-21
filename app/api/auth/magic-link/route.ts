import { NextResponse, type NextRequest } from "next/server";
import { fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { assertSameOrigin, buildAppOrigin, requestMagicLink } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/magic-link — email a single-use sign-in link (or return a dev link locally). */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const result = await requestMagicLink(appDb, body.email, buildAppOrigin(req));
    return NextResponse.json(
      {
        ok: true,
        emailed: result.emailed,
        email: result.email,
        expiresAt: result.expiresAt,
        ...(result.devLink ? { devLink: result.devLink, devToken: result.devToken, message: "Email delivery is not configured — use the one-time link below." } : { message: "Check your inbox for a one-time sign-in link." }),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
