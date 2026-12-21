"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn, copyText } from "@/lib/client-utils";

/** Clipboard button with a transient "Copied" state. Light and dark surfaces supported. */
export function CopyButton({
  text,
  label,
  tone = "light",
  className,
}: {
  text: string;
  label: string;
  tone?: "light" | "dark";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  async function handleCopy() {
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 1700);
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25 active:scale-[0.98]",
        tone === "light"
          ? "border border-line bg-surface text-ink-soft hover:border-ink/25 hover:bg-surface-2 hover:text-ink"
          : "bg-white/10 text-white/80 ring-1 ring-white/10 hover:bg-white/15 hover:text-white",
        className,
      )}
    >
      {copied ? (
        <Check className={cn("h-3.5 w-3.5", tone === "dark" ? "text-primary" : "text-positive-deep")} strokeWidth={2.6} />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
      <span>{copied ? "Copied" : label}</span>
    </button>
  );
}
