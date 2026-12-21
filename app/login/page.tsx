import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "@/services/auth";
import { LoginClient } from "./LoginClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const ctx = await getServerSession();
  if (ctx) redirect(ctx.stall ? "/pos" : "/onboarding");
  const params = await searchParams;
  const errorCode = typeof params.error === "string" ? params.error : null;
  return <LoginClient initialErrorCode={errorCode} />;
}
