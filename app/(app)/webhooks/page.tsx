import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { WebhookClient } from "@/components/webhooks/WebhookClient";
import { getAppDb } from "@/lib/db";
import { env } from "@/lib/env";
import { getServerSession } from "@/services/auth";
import { readStallSecret } from "@/services/stalls";
import { listWebhookLogs } from "@/services/webhooks";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Webhooks",
};

/** Public origin for the endpoint URL, preferring APP_URL then the request host. */
async function resolveInitialOrigin(): Promise<string> {
  const configured = env().appUrl.replace(/\/+$/, "");
  if (configured) return configured;
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") || headerList.get("host");
  if (!host) return "";
  const forwardedProto = headerList.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const local = /^(localhost|127\.|\[::1\]|192\.168\.|10\.)/.test(host);
  return `${forwardedProto || (local ? "http" : "https")}://${host}`;
}

export default async function WebhooksPage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  const appDb = await getAppDb();
  const [initialLogs, initialOrigin] = await Promise.all([
    listWebhookLogs(appDb, ctx.stall.id, { limit: 8 }),
    resolveInitialOrigin(),
  ]);

  return (
    <WebhookClient
      initialSecret={readStallSecret(ctx.stall)}
      initialSecretPrefix={ctx.stall.webhook_secret_prefix}
      initialOrigin={initialOrigin}
      initialLogs={initialLogs.logs}
      initialStats={initialLogs.stats}
    />
  );
}
