import { redirect } from "next/navigation";
import { getServerSession } from "@/services/auth";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  redirect(ctx.stall ? "/pos" : "/onboarding");
}
