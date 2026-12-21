import { NextResponse, type NextRequest } from "next/server";
import { fail } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { getCookieToken, getSessionByToken } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/auth/session — current owner session (never exposes the webhook secret). */
export async function GET(req: NextRequest) {
  try {
    const appDb = await getAppDb();
    const ctx = await getSessionByToken(appDb, getCookieToken(req));
    if (!ctx) return NextResponse.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
    return NextResponse.json(
      {
        ok: true,
        user: { id: ctx.user.id, email: ctx.user.email, name: ctx.user.name },
        stall: ctx.stall ? toStallDTO(ctx.stall) : null,
        expiresAt: ctx.session.expires_at,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
