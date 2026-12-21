import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogsClient } from "@/components/logs/LogsClient";
import { getAppDb } from "@/lib/db";
import { getServerSession } from "@/services/auth";
import { listWebhookLogs } from "@/services/webhooks";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Raw Logs",
};

export default async function LogsPage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  const appDb = await getAppDb();
  const { logs, stats } = await listWebhookLogs(appDb, ctx.stall.id, { limit: 300 });

  return <LogsClient initialLogs={logs} initialStats={stats} generatedAt={new Date().toISOString()} />;
}
