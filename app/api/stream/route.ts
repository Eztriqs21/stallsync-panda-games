import type { NextRequest } from "next/server";
import { getAppDb } from "@/lib/db";
import { getStallHub } from "@/lib/realtime";
import { getCookieToken, getSessionByToken } from "@/services/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Heartbeat keeps proxies from closing idle SSE connections. */
const HEARTBEAT_MS = 20_000;

/**
 * Server-Sent Events stream for instant multi-screen updates.
 * The dashboard still polls every 4 seconds as a fallback (and on reconnect).
 */
export async function GET(req: NextRequest) {
  // In-memory pub/sub is not shared across serverless instances (Vercel); clients poll instead.
  if (process.env.VERCEL === "1" || process.env.NEXT_PUBLIC_DISABLE_LIVE_STREAM === "1") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  const appDb = await getAppDb();
  const ctx = await getSessionByToken(appDb, getCookieToken(req));
  if (!ctx?.stall) {
    return new Response(JSON.stringify({ ok: false, error: "UNAUTHORIZED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  const stallId = ctx.stall.id;
  const encoder = new TextEncoder();
  let closed = false;
  // Assigned in start(); invoked by stream cancel() and request abort.
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (payload: string): boolean => {
        if (closed) return false;
        try {
          controller.enqueue(encoder.encode(payload));
          return true;
        } catch {
          closed = true;
          return false;
        }
      };

      // If the first frame can't be written the client is already gone — never subscribe.
      const ready =
        send("retry: 3000\n\n") &&
        send(`data: ${JSON.stringify({ type: "ping", at: new Date().toISOString(), stallId })}\n\n`);
      if (!ready) {
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
        return;
      }

      const unsubscribe = getStallHub().subscribe(stallId, (event) => {
        send(`data: ${JSON.stringify({ ...event, stallId })}\n\n`);
      });
      const heartbeat = setInterval(() => {
        send(`: heartbeat ${Date.now()}\n\n`);
      }, HEARTBEAT_MS);

      const onAbort = () => cleanup();
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        req.signal.removeEventListener("abort", onAbort);
        try {
          controller.close();
        } catch {
          // already closed by the consumer
        }
      };

      if (req.signal.aborted) {
        cleanup();
        return;
      }
      req.signal.addEventListener("abort", onAbort, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
