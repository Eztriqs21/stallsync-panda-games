import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PosClient } from "@/components/pos/PosClient";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import type { DashboardResponse } from "@/lib/types";
import { getServerSession } from "@/services/auth";
import { listGames } from "@/services/stalls";
import { getDashboard } from "@/services/transactions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Register",
};

export default async function PosPage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  const appDb = await getAppDb();
  const [games, data] = await Promise.all([
    listGames(appDb, ctx.stall.id, false),
    getDashboard(appDb, ctx.stall, { limit: 100 }),
  ]);

  const initialDashboard: DashboardResponse = {
    ok: true,
    stall: toStallDTO(ctx.stall),
    summary: data.summary,
    transactions: data.transactions,
    filters: data.filters,
    generatedAt: data.generatedAt,
  };

  return <PosClient initialDashboard={initialDashboard} initialGames={games} />;
}
