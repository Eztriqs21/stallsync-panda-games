import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/AppShell";
import { ToastProvider } from "@/components/ui/Toast";
import { toStallDTO } from "@/lib/dto";
import { getServerSession } from "@/services/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getServerSession();
  if (!ctx) redirect("/login");
  if (!ctx.stall) redirect("/onboarding");

  return (
    <ToastProvider>
      <AppShell
        user={{ id: ctx.user.id, email: ctx.user.email, name: ctx.user.name }}
        stall={toStallDTO(ctx.stall)}
      >
        {children}
      </AppShell>
    </ToastProvider>
  );
}
