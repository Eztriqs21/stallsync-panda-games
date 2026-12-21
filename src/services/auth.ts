import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { Resend } from "resend";
import type { AppDb } from "@/lib/db";
import type { SessionTable, StallTable, UserTable } from "@/lib/db/types";
import { generateId, hashSecret, randomToken, safeEqual, sha256Hex } from "@/lib/crypto";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/env";
import { env as readEnv } from "@/lib/env";
import { toStallDTO } from "@/lib/dto";
import { getStallById, getStallBySecret } from "./stalls";

export const SESSION_COOKIE = "stallsync_session";
export const SESSION_TTL_DAYS = 30;
export const MAGIC_LINK_TTL_MINUTES = 15;

export interface SessionContext {
  session: SessionTable;
  user: UserTable;
  stall: StallTable | null;
}

export type AuthContext =
  | { kind: "session"; user: UserTable; stall: StallTable; session: SessionTable }
  | { kind: "secret"; user: null; stall: StallTable; session: null };

export function parseCookieHeader(header: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(value);
      } catch {
        result[key] = value;
      }
    }
  }
  return result;
}

export async function createSession(appDb: AppDb, userId: string, stallId: string | null): Promise<{ token: string; expiresAt: string }> {
  const token = randomToken(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await appDb.db
    .insertInto("sessions")
    .values({
      token_hash: sha256Hex(token),
      user_id: userId,
      stall_id: stallId,
      created_at: now.toISOString(),
      expires_at: expires.toISOString(),
    })
    .execute();
  return { token, expiresAt: expires.toISOString() };
}

export async function destroySession(appDb: AppDb, token: string | null | undefined): Promise<void> {
  if (!token) return;
  await appDb.db.deleteFrom("sessions").where("token_hash", "=", sha256Hex(token)).execute();
}

export async function getSessionByToken(appDb: AppDb, token: string | null | undefined): Promise<SessionContext | null> {
  if (!token) return null;
  const row = await appDb.db
    .selectFrom("sessions")
    .innerJoin("users", "users.id", "sessions.user_id")
    .select([
      "sessions.token_hash as s_token_hash",
      "sessions.user_id as s_user_id",
      "sessions.stall_id as s_stall_id",
      "sessions.created_at as s_created_at",
      "sessions.expires_at as s_expires_at",
      "users.id as u_id",
      "users.email as u_email",
      "users.name as u_name",
      "users.created_at as u_created_at",
    ])
    .where("sessions.token_hash", "=", sha256Hex(token))
    .executeTakeFirst();
  if (!row) return null;
  if (row.s_expires_at <= new Date().toISOString()) {
    await appDb.db.deleteFrom("sessions").where("token_hash", "=", row.s_token_hash).execute();
    return null;
  }
  const stall = row.s_stall_id ? await getStallById(appDb, row.s_stall_id) : null;
  return {
    session: {
      token_hash: row.s_token_hash,
      user_id: row.s_user_id,
      stall_id: row.s_stall_id,
      created_at: row.s_created_at,
      expires_at: row.s_expires_at,
    },
    user: { id: row.u_id, email: row.u_email, name: row.u_name, created_at: row.u_created_at },
    stall,
  };
}

export function getCookieToken(req: Request): string | null {
  const cookieHeader = req.headers.get("cookie");
  return parseCookieHeader(cookieHeader)[SESSION_COOKIE] ?? null;
}

export function extractSecretFromHeaders(req: Request): string | null {
  const headerSecret = req.headers.get("x-webhook-secret") || req.headers.get("x-stall-secret");
  if (headerSecret) return headerSecret.trim();
  const auth = req.headers.get("authorization");
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return null;
}

export interface ResolveAuthOptions {
  /** Allow x-webhook-secret / Authorization: Bearer / bodySecret. */
  allowSecret?: boolean;
  bodySecret?: string | null;
  /** Require the stall to exist in the session (default true). */
  requireStall?: boolean;
}

/** Resolves owner-session cookie auth first, then stall webhook API key auth. */
export async function resolveAuth(req: Request, appDb: AppDb, options: ResolveAuthOptions = {}): Promise<AuthContext | null> {
  const sessionToken = getCookieToken(req);
  if (sessionToken) {
    const ctx = await getSessionByToken(appDb, sessionToken);
    if (ctx?.stall) {
      return { kind: "session", user: ctx.user, stall: ctx.stall, session: ctx.session };
    }
  }
  if (options.allowSecret) {
    const secret = extractSecretFromHeaders(req) || options.bodySecret?.trim() || null;
    if (secret) {
      const stall = await getStallBySecret(appDb, secret);
      if (stall) return { kind: "secret", user: null, stall, session: null };
    }
  }
  return null;
}

export function isSecureRequest(req: Request): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedProto) return forwardedProto.split(",")[0].trim() === "https";
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return env().isProd;
  }
}

/** Basic CSRF defense for cookie-authenticated mutations. */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) return;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return;
  try {
    const originHost = new URL(origin).host;
    if (originHost !== host) {
      throw new AppError(403, "BAD_ORIGIN", "Cross-origin request blocked");
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(403, "BAD_ORIGIN", "Invalid Origin header");
  }
}

export function sessionCookieOptions(req: Request, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureRequest(req),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/** Server components / server actions helper. */
export async function getServerSession(): Promise<SessionContext | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value ?? null;
  if (!token) return null;
  const { getAppDb } = await import("@/lib/db");
  const appDb = await getAppDb();
  return getSessionByToken(appDb, token);
}

export function normalizeEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
    throw new AppError(400, "INVALID_EMAIL", "Enter a valid email address");
  }
  return email;
}

export interface MagicLinkResult {
  email: string;
  /** Present only when email delivery is not configured (local / LAN mode). */
  devLink?: string;
  devToken?: string;
  expiresAt: string;
  emailed: boolean;
}

export function buildAppOrigin(req: Request): string {
  const configured = readEnv().appUrl.replace(/\/+$/, "");
  if (configured) return configured;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() || (isSecureRequest(req) ? "https" : "http");
  if (host) return `${proto}://${host}`;
  try {
    return new URL(req.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export async function requestMagicLink(appDb: AppDb, rawEmail: unknown, origin: string): Promise<MagicLinkResult> {
  const email = normalizeEmail(rawEmail);
  const now = new Date();
  const expires = new Date(now.getTime() + MAGIC_LINK_TTL_MINUTES * 60 * 1000);
  const token = randomToken(32);
  await appDb.db
    .insertInto("magic_links")
    .values({
      token_hash: sha256Hex(token),
      email,
      created_at: now.toISOString(),
      expires_at: expires.toISOString(),
      used_at: null,
    })
    .execute();

  // Opportunistic cleanup of expired links (keeps the table tiny).
  await appDb.db.deleteFrom("magic_links").where("expires_at", "<", new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()).execute();

  const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
  const cfg = readEnv();
  if (cfg.resendApiKey) {
    const resend = new Resend(cfg.resendApiKey);
    const { error } = await resend.emails.send({
      from: cfg.magicLinkFrom,
      to: email,
      subject: "Your StallSync sign-in link",
      text: `Sign in to StallSync: ${link}\n\nThis link expires in ${MAGIC_LINK_TTL_MINUTES} minutes and can be used once.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;color:#17231c">
        <h2 style="margin:0 0 8px">StallSync sign-in</h2>
        <p style="color:#55615a">Tap the button below to open your stall dashboard. This link works once and expires in ${MAGIC_LINK_TTL_MINUTES} minutes.</p>
        <p style="margin:24px 0"><a href="${link}" style="background:#1f5e43;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700">Sign in to StallSync</a></p>
        <p style="font-size:12px;color:#8a938d;word-break:break-all">${link}</p>
      </div>`,
    });
    if (error) {
      console.error("[stallsync] magic link email failed", error);
      return { email, devLink: link, devToken: token, expiresAt: expires.toISOString(), emailed: false };
    }
    return { email, expiresAt: expires.toISOString(), emailed: true };
  }

  if (cfg.nodeEnv === "production" && process.env.ALLOW_DEV_MAGIC_LINKS !== "true") {
    throw new AppError(503, "EMAIL_NOT_CONFIGURED", "Email delivery is not configured. Ask the owner for a sign-in link or use the demo login.");
  }

  // No email provider configured (local / trusted LAN mode): return the link in-app.
  return { email, devLink: link, devToken: token, expiresAt: expires.toISOString(), emailed: false };
}

export interface VerifyMagicLinkResult {
  token: string;
  expiresAt: string;
  user: UserTable;
  stall: StallTable | null;
}

export async function verifyMagicLink(appDb: AppDb, rawToken: unknown): Promise<VerifyMagicLinkResult> {
  const token = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!token) throw new AppError(400, "INVALID_TOKEN", "Sign-in link is invalid");
  const hash = sha256Hex(token);
  const now = new Date().toISOString();

  const link = await appDb.db.selectFrom("magic_links").selectAll().where("token_hash", "=", hash).executeTakeFirst();
  if (!link) throw new AppError(400, "INVALID_TOKEN", "Sign-in link is invalid. Request a new one.");
  if (link.used_at) throw new AppError(400, "TOKEN_USED", "This sign-in link has already been used. Request a new one.");
  if (link.expires_at <= now) throw new AppError(400, "TOKEN_EXPIRED", "This sign-in link has expired. Request a new one.");

  // Single-use: update only if still unused.
  const claimed = await appDb.db
    .updateTable("magic_links")
    .set({ used_at: now })
    .where("token_hash", "=", hash)
    .where("used_at", "is", null)
    .executeTakeFirst();
  if (Number(claimed.numUpdatedRows) !== 1) throw new AppError(400, "TOKEN_USED", "This sign-in link has already been used. Request a new one.");

  let user = await appDb.db.selectFrom("users").selectAll().where("email", "=", link.email).executeTakeFirst();
  if (!user) {
    const id = generateId("usr");
    await appDb.db.insertInto("users").values({ id, email: link.email, name: null, created_at: now }).execute();
    user = (await appDb.db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst())!;
  }
  const stall = await appDb.db.selectFrom("stalls").selectAll().where("owner_user_id", "=", user.id).orderBy("created_at", "asc").executeTakeFirst();
  const session = await createSession(appDb, user.id, stall?.id ?? null);
  return { token: session.token, expiresAt: session.expiresAt, user, stall: stall ?? null };
}

export async function demoLogin(appDb: AppDb): Promise<VerifyMagicLinkResult> {
  if (!readEnv().allowDemoLogin) throw new AppError(403, "DEMO_DISABLED", "Demo login is disabled on this deployment");
  const email = readEnv().seedOwnerEmail.trim().toLowerCase();
  const user = await appDb.db.selectFrom("users").selectAll().where("email", "=", email).executeTakeFirst();
  if (!user) throw new AppError(503, "DEMO_NOT_SEEDED", "Demo stall has not been seeded yet");
  const stall = await appDb.db.selectFrom("stalls").selectAll().where("owner_user_id", "=", user.id).orderBy("created_at", "asc").executeTakeFirst();
  if (!stall) throw new AppError(503, "DEMO_NOT_SEEDED", "Demo stall has not been seeded yet");
  const session = await createSession(appDb, user.id, stall.id);
  return { token: session.token, expiresAt: session.expiresAt, user, stall };
}

export async function setSessionStall(appDb: AppDb, sessionTokenHash: string, stallId: string): Promise<void> {
  await appDb.db.updateTable("sessions").set({ stall_id: stallId }).where("token_hash", "=", sessionTokenHash).execute();
}

export async function rotateSession(appDb: AppDb, oldToken: string | null, userId: string, stallId: string | null): Promise<{ token: string; expiresAt: string }> {
  await destroySession(appDb, oldToken);
  return createSession(appDb, userId, stallId);
}

/** Used by the public health endpoint: verifies a supplied secret without revealing the stall. */
export async function isSecretValid(appDb: AppDb, secret: string | null | undefined): Promise<boolean> {
  const stall = await getStallBySecret(appDb, secret ?? "");
  return Boolean(stall);
}

export function describeAuth(ctx: AuthContext): string {
  return ctx.kind === "session" ? ctx.user.email : `device:${ctx.stall.webhook_secret_prefix}`;
}

export function verifySignedToken(token: string, expected: string): boolean {
  return safeEqual(token, expected);
}

export function requireWebhookSecretMatch(supplied: string | null, storedHash: string): boolean {
  if (!supplied) return false;
  return hashSecret(supplied) === storedHash;
}
