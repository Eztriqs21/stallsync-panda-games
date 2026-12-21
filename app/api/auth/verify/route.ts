import { NextResponse, type NextRequest } from "next/server";
import { getAppDb } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { SESSION_COOKIE, SESSION_TTL_DAYS, buildAppOrigin, sessionCookieOptions, verifyMagicLink } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/auth/verify?token=… — consumes the magic link, sets the session cookie, redirects. */
export async function GET(req: NextRequest) {
  const origin = buildAppOrigin(req);
  const token = req.nextUrl.searchParams.get("token");
  try {
    const appDb = await getAppDb();
    const result = await verifyMagicLink(appDb, token);
    const destination = result.stall ? "/pos" : "/onboarding";
    const res = NextResponse.redirect(new URL(destination, origin), { status: 303 });
    res.cookies.set(SESSION_COOKIE, result.token, sessionCookieOptions(req, SESSION_TTL_DAYS * 24 * 60 * 60));
    return res;
  } catch (error) {
    const code = error instanceof AppError ? error.code : "VERIFY_FAILED";
    const res = NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(code)}`, origin), { status: 303 });
    return res;
  }
}
