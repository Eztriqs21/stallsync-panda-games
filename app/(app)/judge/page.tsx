import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { JudgeClient } from "@/components/judge/JudgeClient";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { getServerSession } from "@/services/auth";
import { listGames } from "@/services/stalls";
import { getAuditEvents, getDashboard, getVoidedTransactions } from "@/services/transactions";
import { listWebhookLogs } from "@/services/webhooks";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Judge Summary",
};

export default async function JudgePage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  const appDb = await getAppDb();
  const [dashboard, games, voided, audit, logResult] = await Promise.all([
    getDashboard(appDb, ctx.stall, { includeVoided: true, limit: 500 }),
    listGames(appDb, ctx.stall.id, true),
    getVoidedTransactions(appDb, ctx.stall.id),
    getAuditEvents(appDb, ctx.stall.id, 60),
    listWebhookLogs(appDb, ctx.stall.id, { limit: 1 }),
  ]);

  return (
    <JudgeClient
      stall={toStallDTO(ctx.stall)}
      initialSummary={dashboard.summary}
      initialGeneratedAt={dashboard.generatedAt}
      games={games}
      voidedTransactions={voided}
      auditEvents={audit}
      logStats={logResult.stats}
    />
  );
}
