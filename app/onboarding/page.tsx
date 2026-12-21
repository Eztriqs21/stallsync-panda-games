import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "@/services/auth";
import { OnboardingClient } from "./OnboardingClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Set up your stall",
};

export default async function OnboardingPage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (ctx.stall) redirect("/pos");
  return <OnboardingClient userEmail={ctx.user.email} userName={ctx.user.name} />;
}
