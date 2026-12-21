import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { SESSION_COOKIE, assertSameOrigin, destroySession, getCookieToken } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/auth/logout — revokes the current session and clears the cookie. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const appDb = await getAppDb();
    await destroySession(appDb, getCookieToken(req));
    const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
    return res;
  } catch (error) {
    return fail(error);
  }
}
