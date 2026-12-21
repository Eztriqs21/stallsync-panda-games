"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";
import { cn } from "@/lib/client-utils";

type ToastTone = "success" | "error" | "info" | "warning";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastApi {
  push: (message: string, tone?: ToastTone) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

const TONE_STYLES: Record<ToastTone, { box: string; icon: typeof CheckCircle2; iconColor: string }> = {
  success: { box: "border-white/10 bg-ink text-white", icon: CheckCircle2, iconColor: "text-primary" },
  error: { box: "border-negative/50 bg-[#320707] text-white", icon: XCircle, iconColor: "text-negative-soft" },
  warning: { box: "border-warning/30 bg-[#3b2a10] text-white", icon: AlertTriangle, iconColor: "text-warning" },
  info: { box: "border-white/10 bg-ink text-white", icon: Info, iconColor: "text-accent-cyan" },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, tone: ToastTone = "success") => {
      const id = nextId.current++;
      setItems((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), tone === "error" ? 5200 : 3800);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (message) => push(message, "success"),
      error: (message) => push(message, "error"),
      info: (message) => push(message, "info"),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex flex-col items-center gap-2 px-4 lg:bottom-6 lg:items-end lg:px-8">
        {items.map((item) => {
          const style = TONE_STYLES[item.tone];
          const Icon = style.icon;
          return (
            <div
              key={item.id}
              role="status"
              className={cn(
                "pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-3xl border px-4 py-3.5 text-sm font-medium shadow-lift motion-safe:animate-toast-in",
                style.box,
              )}
            >
              <Icon className={cn("mt-0.5 h-5 w-5 shrink-0", style.iconColor)} strokeWidth={2.4} />
              <p className="min-w-0 flex-1 leading-relaxed">{item.message}</p>
              <button type="button" onClick={() => dismiss(item.id)} className="rounded-full p-0.5 opacity-60 transition hover:opacity-100" aria-label="Dismiss notification">
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
