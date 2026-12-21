import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SettingsClient } from "@/components/setup/SettingsClient";
import { getAppDb } from "@/lib/db";
import { toStallDTO } from "@/lib/dto";
import { getServerSession } from "@/services/auth";
import { listGames } from "@/services/stalls";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Games & Setup",
};

export default async function SetupPage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  const appDb = await getAppDb();
  const games = await listGames(appDb, ctx.stall.id, true);

  return <SettingsClient stall={toStallDTO(ctx.stall)} initialGames={games} />;
}
