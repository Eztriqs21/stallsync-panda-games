import { NextResponse, type NextRequest } from "next/server";
import { fail, readJsonObject } from "@/lib/api-helpers";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { assertSameOrigin, getCookieToken, getSessionByToken } from "@/services/auth";
import { createStall } from "@/services/stalls";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/stalls — onboarding: create a stall owned by the signed-in user, with starter games. */
export async function POST(req: NextRequest) {
  try {
    const body = await readJsonObject(req);
    const appDb = await getAppDb();
    const token = getCookieToken(req);
    const ctx = await getSessionByToken(appDb, token);
    if (!ctx) return NextResponse.json({ ok: false, error: "UNAUTHORIZED", message: "Sign in first" }, { status: 401 });
    assertSameOrigin(req);

    const template = body.template === "blank" ? "blank" : "carnival";
    const name = typeof body.name === "string" ? body.name : "";
    const { stall, games } = await createStall(appDb, {
      ownerUserId: ctx.user.id,
      name,
      template,
      currency: typeof body.currency === "string" ? body.currency : "INR",
    });
    if (token) {
      await appDb.db.updateTable("sessions").set({ stall_id: stall.id }).where("token_hash", "=", ctx.session.token_hash).execute();
    }
    return NextResponse.json(
      { ok: true, stall: toStallDTO(stall), games, redirect: "/pos" },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return fail(error);
  }
}
