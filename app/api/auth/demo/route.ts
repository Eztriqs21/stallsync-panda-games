import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { SESSION_COOKIE, SESSION_TTL_DAYS, assertSameOrigin, demoLogin, sessionCookieOptions } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/demo — one-click entry into the seeded Panda Games demo stall. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const appDb = await getAppDb();
    const result = await demoLogin(appDb);
    const res = NextResponse.json(
      { ok: true, redirect: result.stall ? "/pos" : "/onboarding", user: { id: result.user.id, email: result.user.email, name: result.user.name } },
      { headers: { "Cache-Control": "no-store" } },
    );
    res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions(req, SESSION_TTL_DAYS * 24 * 60 * 60));
    return res;
  } catch (error) {
    return fail(error);
  }
}
