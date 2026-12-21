"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BatteryCharging,
  ChevronDown,
  ChevronRight,
  Code2,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Send,
  ShieldCheck,
  Smartphone,
  Terminal,
  Webhook,
  XCircle,
} from "lucide-react";
import { CopyButton } from "@/components/ui/CopyButton";
import { RelativeTime } from "@/components/ui/RelativeTime";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useStallLive } from "@/hooks/useStallLive";
import { ApiError, apiFetch, cn, formatIstTime } from "@/lib/client-utils";
import type { RawLogDTO } from "@/lib/types";
import {
  ACCEPTED_PRESETS,
  IGNORED_PRESETS,
  makeUniqueUtr,
  outcomeStyle,
  summarizeLog,
  type IgnoredPreset,
  type WebhookPreset,
} from "./presets";

const MAX_CONSOLE = 12;
const RECENT_LOG_LIMIT = 8;

interface WebhookClientProps {
  initialSecret: string;
  initialSecretPrefix: string;
  initialOrigin: string;
  initialLogs: RawLogDTO[];
  initialStats: Record<string, number>;
}

interface WebhookResult {
  id: number;
  label: string;
  at: string;
  durationMs: number;
  status: number;
  ok: boolean;
  body: Record<string, unknown>;
  requestBody: string;
}

const STAT_BITS: Array<{ key: string; label: string; className: string }> = [
  { key: "accepted", label: "Accepted", className: "bg-leaf text-forest" },
  { key: "duplicate", label: "Duplicate", className: "bg-berry-soft text-berry" },
  { key: "ignored", label: "Ignored", className: "bg-surface-2 text-ink-soft ring-1 ring-line" },
  { key: "rejected", label: "Rejected", className: "bg-coral-soft text-negative-deep" },
  { key: "error", label: "Error", className: "bg-negative text-white" },
];

function buildTemplate(secret: string): string {
  return `{
  "secret": "${secret}",
  "title": "{not_title}",
  "text": "{not_text}",
  "source": "macrodroid"
}`;
}

function buildCurl(url: string, template: string): string {
  return `curl -X POST "${url}" \\\n  -H "Content-Type: application/json" \\\n  -d '${template.replace(/\n\s*/g, " ")}'`;
}

function maskSecret(secret: string): string {
  if (!secret) return "Not configured — generate a new key";
  return `${secret.slice(0, 10)}${"•".repeat(24)}`;
}

function originHost(origin: string): string {
  try {
    return new URL(origin).host;
  } catch {
    return "Awaiting endpoint";
  }
}

function outcomeOf(result: WebhookResult): string {
  const raw = typeof result.body.outcome === "string" ? result.body.outcome.toUpperCase() : "";
  if (raw) return raw;
  return result.ok ? "ACCEPTED" : "ERROR";
}

function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

const ConsoleEntry = memo(function ConsoleEntry({ result }: { result: WebhookResult }) {
  const [open, setOpen] = useState(false);
  const outcome = outcomeOf(result);
  const reason = typeof result.body.reason === "string" ? result.body.reason : null;
  const duplicateOf = typeof result.body.duplicateOf === "string" ? result.body.duplicateOf : null;
  const summary =
    typeof result.body.message === "string" && result.body.message
      ? result.body.message
      : result.ok
        ? "Request accepted"
        : `Request failed (${result.status})`;

  return (
    <li className="rounded-2xl border border-white/10 bg-white/[0.045] p-3.5 motion-safe:animate-slide-in">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className={cn("chip !px-2 !py-0.5 !text-[10px] !tracking-[0.06em]", outcomeStyle(outcome))}>{outcome}</span>
        <span className="min-w-0 text-[12.5px] font-semibold text-white/90">{result.label}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] text-white/45">
          <span
            className={cn(
              "rounded-full px-2 py-0.5 font-bold",
              result.status < 400 ? "bg-primary/20 text-primary" : "bg-negative/30 text-negative-soft",
            )}
          >
            {result.status}
          </span>
          {result.durationMs} ms
        </span>
      </div>

      <p className="mt-1.5 text-[12.5px] leading-relaxed text-white/75">{summary}</p>
      {reason && reason !== outcome ? (
        <p className="mt-1 break-all font-mono text-[10.5px] text-white/45">reason: {reason}</p>
      ) : null}
      {duplicateOf ? (
        <p className="mt-0.5 break-all font-mono text-[10.5px] text-primary/90">existing tx: {duplicateOf}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-white/40">
        <span>{formatIstTime(result.at)} IST</span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold text-white/60 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {open ? "Hide details" : "Response & request"}
        </button>
      </div>

      {open ? (
        <div className="mt-2.5 grid gap-2.5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">Response body</p>
            <pre className="scroll-slim mt-1 max-h-64 overflow-auto rounded-xl bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-primary-pale">
              {JSON.stringify(result.body, null, 2)}
            </pre>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/35">Request body sent</p>
            <pre className="scroll-slim mt-1 max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-xl bg-black/35 p-3 font-mono text-[11px] leading-relaxed text-white/60">
              {prettyJson(result.requestBody)}
            </pre>
          </div>
        </div>
      ) : null}
    </li>
  );
});

export function WebhookClient({
  initialSecret,
  initialSecretPrefix,
  initialOrigin,
  initialLogs,
  initialStats,
}: WebhookClientProps) {
  const toast = useToast();
  const [secret, setSecret] = useState(initialSecret);
  const [prefix, setPrefix] = useState(initialSecretPrefix);
  const [origin, setOrigin] = useState(initialOrigin);
  const [revealed, setRevealed] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [templateTab, setTemplateTab] = useState<"macro" | "curl">("macro");
  const [customPayload, setCustomPayload] = useState(() => buildTemplate(initialSecret));
  const [results, setResults] = useState<WebhookResult[]>([]);
  const [sending, setSending] = useState<string | null>(null);
  const [logs, setLogs] = useState<RawLogDTO[]>(initialLogs);
  const [stats, setStats] = useState<Record<string, number>>(initialStats);

  const inflightRef = useRef(false);
  const resultSeqRef = useRef(0);

  // The browser knows the real public origin (LAN IP, tunnel, preview domain).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const liveOrigin = window.location.origin;
    if (liveOrigin) setOrigin((current) => (current === liveOrigin ? current : liveOrigin));
  }, []);

  const webhookUrl = useMemo(
    () => (origin ? `${origin}/api/webhooks/upi` : "/api/webhooks/upi"),
    [origin],
  );
  const template = useMemo(() => buildTemplate(secret), [secret]);
  const curl = useMemo(() => buildCurl(webhookUrl, template), [webhookUrl, template]);

  // ── Recent logs (refreshed after every send + live events) ───────────────
  const logsSeqRef = useRef(0);
  const logsSigRef = useRef<string | null>(null);
  if (logsSigRef.current === null) logsSigRef.current = JSON.stringify({ logs: initialLogs, stats: initialStats });

  const refreshLogs = useCallback(async () => {
    const seq = ++logsSeqRef.current;
    try {
      const data = await apiFetch<{ logs: RawLogDTO[]; stats: Record<string, number> }>(
        `/api/logs?limit=${RECENT_LOG_LIMIT}`,
      );
      if (seq !== logsSeqRef.current) return;
      const sig = JSON.stringify({ logs: data.logs, stats: data.stats });
      if (sig === logsSigRef.current) return;
      logsSigRef.current = sig;
      setLogs(data.logs);
      setStats(data.stats);
    } catch {
      // Keep the last good snapshot — the shell live indicator covers connectivity.
    }
  }, []);

  // Throttle live log refreshes so a burst of log events collapses into one request.
  const logsTimerRef = useRef<number | null>(null);
  const logsLastAtRef = useRef(0);
  const scheduleLogsRefresh = useCallback(() => {
    if (logsTimerRef.current !== null) return;
    const run = () => {
      logsTimerRef.current = null;
      logsLastAtRef.current = Date.now();
      void refreshLogs();
    };
    const elapsed = Date.now() - logsLastAtRef.current;
    if (elapsed >= 300) run();
    else logsTimerRef.current = window.setTimeout(run, 300 - elapsed);
  }, [refreshLogs]);

  useEffect(
    () => () => {
      if (logsTimerRef.current !== null) window.clearTimeout(logsTimerRef.current);
    },
    [],
  );

  useStallLive((event) => {
    if (event.type === "log" || event.type === "poll" || event.type === "focus" || event.type === "reconnect") {
      scheduleLogsRefresh();
    }
  });

  // ── Sending notifications at the real endpoint ───────────────────────────
  function announce(result: WebhookResult) {
    const outcome = outcomeOf(result);
    const message = typeof result.body.message === "string" ? result.body.message : "";
    const reason = typeof result.body.reason === "string" ? result.body.reason : "";
    if (outcome === "ACCEPTED") {
      toast.success(message || "Accepted — logged as a UPI Auto sale.");
    } else if (outcome === "DUPLICATE") {
      toast.info(message || "Duplicate blocked — the original sale is unchanged.");
    } else if (outcome === "IGNORED") {
      toast.info(`${reason || "IGNORED"} · ${message || "Ignored — no sale logged."}`);
    } else {
      toast.error(`${reason || outcome} · ${message || `Request failed (${result.status}).`}`);
    }
  }

  async function sendRaw(
    bodyText: string,
    label: string,
    options: { toast?: boolean } = {},
  ): Promise<WebhookResult | null> {
    if (inflightRef.current) return null;
    inflightRef.current = true;
    setSending(label);
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    try {
      const res = await fetch("/api/webhooks/upi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyText,
        cache: "no-store",
        credentials: "same-origin",
      });
      const elapsed = Math.max(0, Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - started));
      const text = await res.text();
      let body: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(text);
        body =
          parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : { raw: text };
      } catch {
        body = { raw: text };
      }
      const result: WebhookResult = {
        id: ++resultSeqRef.current,
        label,
        at: new Date().toISOString(),
        durationMs: elapsed,
        status: res.status,
        ok: res.ok,
        body,
        requestBody: bodyText,
      };
      setResults((prev) => [result, ...prev].slice(0, MAX_CONSOLE));
      if (options.toast !== false) announce(result);
      void refreshLogs();
      return result;
    } catch {
      if (options.toast !== false) toast.error("Could not reach the webhook endpoint — check your connection and try again.");
      return null;
    } finally {
      inflightRef.current = false;
      setSending(null);
    }
  }

  function handleAcceptedPreset(preset: WebhookPreset) {
    const { title, text } = preset.build(makeUniqueUtr());
    void sendRaw(JSON.stringify({ secret, title, text, source: "simulator" }), preset.label);
  }

  function handleIgnoredPreset(preset: IgnoredPreset) {
    void sendRaw(
      JSON.stringify({ secret, title: preset.title, text: preset.text, source: "simulator" }),
      `Noise · ${preset.label}`,
    );
  }

  async function handleDuplicateTest() {
    if (inflightRef.current) return;
    const { title, text } = ACCEPTED_PRESETS[0].build(makeUniqueUtr());
    const payload = JSON.stringify({ secret, title, text, source: "simulator" });
    const first = await sendRaw(payload, "Duplicate test · original alert", { toast: false });
    if (!first) {
      toast.error("Could not reach the webhook endpoint — check your connection and try again.");
      return;
    }
    const second = await sendRaw(payload, "Duplicate test · identical replay", { toast: false });
    if (!second) {
      toast.error("The replay could not be sent — check your connection and try again.");
      return;
    }
    const firstOutcome = outcomeOf(first);
    const secondOutcome = outcomeOf(second);
    const secondReason = typeof second.body.reason === "string" ? second.body.reason : "";
    if (secondOutcome === "DUPLICATE") {
      toast.success(`Replay blocked (${secondReason || "DUPLICATE"}) — the first alert stays the only sale.`);
    } else if (firstOutcome === "DUPLICATE") {
      toast.info("That exact alert was already in the ledger before the test.");
    } else if (firstOutcome === "ACCEPTED") {
      toast.error("Replay was not flagged as a duplicate — open the console to inspect both responses.");
    } else {
      toast.error(`First send returned ${firstOutcome} — see the console for details.`);
    }
  }

  function handleCustomSend(event: FormEvent) {
    event.preventDefault();
    if (inflightRef.current) return;
    const raw = customPayload.trim();
    if (!raw) {
      toast.error("Paste a JSON payload to send.");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      toast.error("That payload isn't valid JSON — fix the syntax before sending.");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      toast.error("The payload must be a JSON object, like the template.");
      return;
    }
    void sendRaw(raw, "Custom payload");
  }

  // ── Key rotation ─────────────────────────────────────────────────────────
  async function handleRotate() {
    if (rotating) return;
    setRotating(true);
    try {
      const data = await apiFetch<{ ok: boolean; webhookSecret: string; webhookSecretPrefix?: string }>("/api/setup", {
        method: "POST",
      });
      setSecret(data.webhookSecret);
      if (data.webhookSecretPrefix) setPrefix(data.webhookSecretPrefix);
      setCustomPayload(buildTemplate(data.webhookSecret));
      setRevealed(true);
      setResults([]);
      setRotateOpen(false);
      toast.success("New webhook key is live. Update MacroDroid before the next sale.");
      void refreshLogs();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not rotate the key. Please try again.");
    } finally {
      setRotating(false);
    }
  }

  const dupBusy = sending !== null && sending.startsWith("Duplicate test");
  const shownTemplate = templateTab === "macro" ? template : curl;
  const totalLogs = stats.total ?? 0;

  return (
    <div className="motion-safe:animate-fade-up">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-soft">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-50 motion-safe:animate-live-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
            </span>
            Auto-UPI pipeline
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-black tracking-[-0.035em] text-ink sm:text-[34px]">
            Webhook setup &amp; live simulator
          </h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            Forward UPI notifications from the stall phone and every credit lands in the ledger automatically — amount, payer
            and UTR parsed, noise rejected, duplicates blocked.
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-full border border-line bg-surface px-3.5 py-2 text-[12px] font-semibold text-ink-soft shadow-sm">
          <Webhook className="h-3.5 w-3.5 text-ink" />
          <span className="max-w-[220px] truncate font-mono text-[11.5px]">{originHost(origin)}</span>
        </div>
      </header>

      <div className="grid items-start gap-4 xl:grid-cols-12 xl:gap-5">
        {/* ── Left: connection, MacroDroid steps, templates ────────────────── */}
        <div className="min-w-0 space-y-4 xl:col-span-5 xl:space-y-5">
          {/* Endpoint & key */}
          <section className="card overflow-hidden" aria-label="Webhook endpoint and key">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                <Webhook className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Connection</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Stall endpoint &amp; key</h2>
              </div>
            </div>

            <div className="space-y-3 px-4 py-4 sm:px-5">
              <div className="rounded-2xl border border-line/80 bg-surface-2/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">Webhook URL</span>
                  <CopyButton text={webhookUrl} label="Copy URL" />
                </div>
                <p className="mt-1.5 break-all font-mono text-[12px] font-medium leading-relaxed text-ink">{webhookUrl}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">
                  POST endpoint · accepts <span className="font-mono">application/json</span>
                </p>
              </div>

              <div className="rounded-2xl border border-line/80 bg-surface-2/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">
                    <KeyRound className="h-3.5 w-3.5 text-ink-deep" /> Webhook key
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRevealed((value) => !value)}
                      aria-label={revealed ? "Hide webhook key" : "Show webhook key"}
                      title={revealed ? "Hide key" : "Reveal key"}
                      className="grid h-7 w-7 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:border-ink/25 hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
                    >
                      {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    <CopyButton text={secret} label="Copy key" />
                    <button
                      type="button"
                      onClick={() => setRotateOpen(true)}
                      title="Generate a new key"
                      className="inline-flex items-center gap-1 rounded-full border border-coral/25 bg-coral-soft px-2.5 py-1 text-[11.5px] font-bold text-negative-deep transition hover:bg-negative hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30"
                    >
                      <RefreshCw className="h-3 w-3" /> New key
                    </button>
                  </div>
                </div>
                <p
                  className={cn(
                    "mt-1.5 break-all font-mono text-[12px] font-medium leading-relaxed",
                    revealed ? "text-ink" : "text-ink-soft",
                  )}
                >
                  {revealed ? secret || "Not configured — generate a new key" : maskSecret(secret)}
                </p>
                <p className="mt-2 text-[11.5px] leading-relaxed text-ink-soft">
                  Prefix <span className="font-mono text-[11px] text-ink">{prefix}…</span> · stored hashed + encrypted.
                  Rotating invalidates the old key immediately.
                </p>
              </div>
            </div>
          </section>

          {/* MacroDroid steps */}
          <section className="card overflow-hidden" aria-label="MacroDroid setup steps">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-berry-soft text-berry">
                <Smartphone className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">On the stall phone</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Connect MacroDroid</h2>
              </div>
            </div>

            <ol className="space-y-3.5 px-4 py-4 sm:px-5">
              {[
                {
                  title: "Create the macro",
                  body: (
                    <>
                      Install <strong className="font-semibold text-ink">MacroDroid</strong> and tap Add Macro → name it{" "}
                      <em className="not-italic font-semibold text-ink">&ldquo;StallSync UPI&rdquo;</em>.
                    </>
                  ),
                },
                {
                  title: "Trigger → Notification Received",
                  body: (
                    <>
                      Choose Trigger → <strong className="font-semibold text-ink">Notification Received</strong>, then pick
                      Google Pay, PhonePe, Paytm and your bank SMS app. Leave the text filters empty — the parser rejects
                      noise safely.
                    </>
                  ),
                },
                {
                  title: "Action → HTTP Request",
                  body: (
                    <>
                      Add Action → Webhooks → <strong className="font-semibold text-ink">HTTP Request</strong>. Method{" "}
                      <span className="kbd">POST</span>, URL = Webhook URL above, Content-Type{" "}
                      <span className="kbd">application/json</span>, Body = the template below. MacroDroid fills{" "}
                      <span className="kbd">{"{not_title}"}</span> and <span className="kbd">{"{not_text}"}</span> from the
                      notification.
                    </>
                  ),
                },
                {
                  title: "Allow access & test",
                  body: (
                    <>
                      Allow notification access when asked, then ⋮ → <strong className="font-semibold text-ink">Test Macro</strong>.
                      The reply appears in the response console and the sale lands in the ledger as{" "}
                      <span className="chip bg-leaf !px-2 !py-0.5 !text-[10px] text-forest">UPI Auto</span>.
                    </>
                  ),
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink font-display text-[12px] font-bold text-primary">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-[14px] font-bold leading-snug text-ink">{step.title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-soft">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mx-4 mb-4 flex items-start gap-3 rounded-2xl border border-warning/60 bg-warning-soft p-3.5 sm:mx-5 sm:mb-5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-warning text-ink">
                <BatteryCharging className="h-4 w-4" strokeWidth={2.3} />
              </span>
              <div>
                <p className="font-display text-[14px] font-bold leading-snug text-ink">
                  Don&apos;t let Android kill the webhook
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-warning-deep">
                  Disable battery optimization for MacroDroid: <strong>Settings → Apps → MacroDroid → Battery → Unrestricted</strong>.
                  On Xiaomi/Redmi/POCO also turn on <strong>Autostart</strong>; on Oppo/Realme/Vivo allow{" "}
                  <strong>background activity</strong>. Inside MacroDroid keep <strong>Keep MacroDroid Alive</strong> on. If a
                  battery saver kills the macro, UPI credits stop auto-logging — cash and manual UPI still work.
                </p>
              </div>
            </div>
          </section>

          {/* Payload templates */}
          <section className="card overflow-hidden" aria-label="Payload templates">
            <div className="flex items-start gap-3 border-b border-line/80 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-soft text-info">
                <Code2 className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Copy &amp; paste</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Payload templates</h2>
              </div>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <div className="overflow-hidden rounded-2xl bg-ink text-white shadow-ink">
                <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
                  <div className="flex gap-0.5 rounded-full bg-white/[0.06] p-0.5" role="group" aria-label="Template type">
                    {(
                      [
                        { key: "macro", label: "MacroDroid body" },
                        { key: "curl", label: "cURL test" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        aria-pressed={templateTab === tab.key}
                        onClick={() => setTemplateTab(tab.key)}
                        className={cn(
                          "rounded-full px-2.5 py-1.5 text-[11.5px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                          templateTab === tab.key ? "bg-primary text-ink shadow-sm" : "text-white/60 hover:text-white",
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <CopyButton text={shownTemplate} label="Copy" tone="dark" />
                </div>
                <pre className="scroll-slim max-h-72 overflow-auto p-3.5 font-mono text-[11.5px] leading-relaxed text-primary-pale">
                  {shownTemplate}
                </pre>
              </div>
              <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-ink-soft">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-deep" />
                <span>
                  The key inside is live for this stall. Anyone holding it can post alerts — rotate it above if it ever
                  leaks, then paste the fresh template into MacroDroid.
                </span>
              </p>
            </div>
          </section>
        </div>

        {/* ── Right: simulator + response console ──────────────────────────── */}
        <div className="min-w-0 space-y-4 xl:col-span-7 xl:space-y-5">
          <section className="card overflow-hidden" aria-label="Live webhook simulator">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-ink text-primary">
                  <FlaskConical className="h-5 w-5" strokeWidth={2.2} />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Try it live</p>
                  <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Notification simulator</h2>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-bold text-ink-soft ring-1 ring-line">
                <ShieldCheck className="h-3.5 w-3.5 text-ink-deep" /> Real API replies
              </span>
            </div>

            <div className="space-y-5 px-4 py-4 sm:px-5 sm:py-5">
              {/* Accepted presets */}
              <div>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="field-label !mb-0">Paid alerts → accepted</span>
                  <span className="text-[11px] font-medium text-ink-faint">Fresh UTR every tap</span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {ACCEPTED_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={sending !== null}
                      onClick={() => handleAcceptedPreset(preset)}
                      className="group rounded-2xl border border-line bg-surface p-3 text-left transition hover:border-primary hover:bg-primary-pale/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/30 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-display text-[13.5px] font-bold leading-tight text-ink">{preset.label}</span>
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-leaf text-forest transition group-hover:bg-ink group-hover:text-primary">
                          <Send className="h-3.5 w-3.5" />
                        </span>
                      </span>
                      <span className="mt-1 block text-[11.5px] leading-snug text-ink-soft">{preset.summary}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Duplicate test */}
              <button
                type="button"
                disabled={sending !== null}
                onClick={() => void handleDuplicateTest()}
                className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-warning/80 bg-warning-soft p-3 text-left transition hover:border-berry/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-berry/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-warning text-ink">
                  {dupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" strokeWidth={2.2} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[13.5px] font-bold leading-snug text-ink">
                    Duplicate test — send the same alert twice
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-berry">
                    First fires ACCEPTED · the identical replay must return DUPLICATE_UTR and add no second sale.
                  </span>
                </span>
                <ArrowRight className="h-4 w-4 shrink-0 text-berry" />
              </button>

              {/* Noise presets */}
              <div>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="field-label !mb-0">Noise alerts → must be ignored</span>
                  <span className="text-[11px] font-medium text-ink-faint">Never logged as a sale</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {IGNORED_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={sending !== null}
                      onClick={() => handleIgnoredPreset(preset)}
                      title={preset.text}
                      className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] font-semibold text-ink-soft transition hover:border-coral/40 hover:bg-coral-soft hover:text-negative-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5 text-negative/80" />
                      {preset.label}
                      <span className="font-mono text-[10px] font-medium text-ink-faint group-hover:text-negative-deep/70">
                        {preset.reason}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom payload */}
              <form onSubmit={handleCustomSend} className="space-y-2" noValidate>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="custom-payload" className="field-label !mb-0">
                    Custom payload{" "}
                    <span className="font-medium normal-case tracking-normal text-ink-faint">(sent as typed)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setCustomPayload(template)}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-bold text-ink-soft transition hover:bg-surface-2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reset to template
                  </button>
                </div>
                <textarea
                  id="custom-payload"
                  value={customPayload}
                  onChange={(event) => setCustomPayload(event.target.value)}
                  rows={7}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  className="scroll-slim w-full resize-y rounded-xl border border-ink/20 bg-surface-2/60 px-3.5 py-3 font-mono text-[12px] leading-relaxed text-ink outline-none transition placeholder:text-ink-faint focus:border-ink focus:bg-surface focus:ring-4 focus:ring-primary/35"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="max-w-md text-[11.5px] leading-relaxed text-ink-soft">
                    A wrong or missing <span className="font-mono text-[11px]">secret</span> returns 401. Try a debit, OTP or
                    failed-payment message to see the reject-first parser at work.
                  </p>
                  <button
                    type="submit"
                    disabled={sending !== null}
                    className="btn btn-primary !px-4 !py-2.5 !text-[13px]"
                  >
                    {sending === "Custom payload" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    Send custom payload
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* Response console */}
          <section
            className="overflow-hidden rounded-3xl bg-ink text-white shadow-ink"
            aria-label="Webhook response console"
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-primary">
                  <Terminal className="h-4 w-4" strokeWidth={2.2} />
                </span>
                <div>
                  <h2 className="font-display text-[15px] font-bold tracking-tight">Response console</h2>
                  <p className="text-[11px] text-white/45">
                    Newest first · last {MAX_CONSOLE} replies · times in IST
                  </p>
                </div>
              </div>
              {results.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setResults([])}
                  className="rounded-full px-3 py-1 text-[11.5px] font-bold text-white/55 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
                >
                  Clear
                </button>
              ) : null}
            </div>

            {results.length === 0 && !sending ? (
              <div className="px-5 py-9 text-center">
                <p className="font-mono text-[12px] text-white/45">$ waiting for a notification…</p>
                <p className="mx-auto mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-white/60">
                  Tap any simulator preset and its live HTTP response will appear here — status, outcome, timing and raw JSON.
                </p>
              </div>
            ) : (
              <ul className="scroll-slim max-h-[560px] space-y-2.5 overflow-y-auto p-3.5 sm:p-4">
                {sending ? (
                  <li className="flex items-center gap-2 rounded-2xl border border-dashed border-white/15 bg-white/[0.03] px-3.5 py-3 text-[12.5px] text-white/60">
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                    <span className="truncate">Sending &ldquo;{sending}&rdquo;…</span>
                  </li>
                ) : null}
                {results.map((result) => (
                  <ConsoleEntry key={result.id} result={result} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* ── Recent raw logs ──────────────────────────────────────────────── */}
      <section className="card mt-4 overflow-hidden sm:mt-5" aria-label="Recent webhook logs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/80 px-4 py-4 sm:px-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Audit trail</p>
            <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Recent webhook logs</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-soft">
              {totalLogs} raw {totalLogs === 1 ? "alert" : "alerts"} processed · every outcome recorded, none deleted
            </p>
          </div>
          <Link href="/logs" className="btn btn-secondary !px-3.5 !py-2 !text-[12.5px]">
            <ScrollText className="h-3.5 w-3.5" />
            Open raw logs <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-line/70 bg-surface-2/50 px-4 py-3 sm:px-5">
          {STAT_BITS.map((bit) => (
            <span
              key={bit.key}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-bold",
                bit.className,
              )}
            >
              {bit.label}
              <span className="tabular-nums">{stats[bit.key] ?? 0}</span>
            </span>
          ))}
        </div>

        {logs.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="font-display text-[15px] font-bold text-ink">No webhook calls yet</p>
            <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
              Send a simulator preset above — the raw request, parsed fields and outcome will be logged here instantly.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {logs.map((log) => (
              <li key={log.id} className="flex items-start gap-3 px-4 py-3 sm:px-5">
                <span className={cn("chip mt-0.5 shrink-0 !px-2 !py-0.5 !text-[10px]", outcomeStyle(log.outcome))}>
                  {log.outcome}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-ink">
                    {log.rawTitle || log.source || "Webhook"}
                    {log.reason && log.reason !== log.outcome ? (
                      <span className="ml-1.5 font-mono text-[10.5px] font-medium text-ink-faint">{log.reason}</span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 truncate text-[12px] text-ink-soft">
                    {summarizeLog(log) || log.rawText || log.parsedPayer || "—"}
                  </p>
                </div>
                <RelativeTime
                  iso={log.createdAt}
                  className="shrink-0 whitespace-nowrap pt-0.5 text-[11.5px] font-medium text-ink-faint"
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Rotate key confirmation ──────────────────────────────────────── */}
      <Modal
        open={rotateOpen}
        onClose={() => {
          if (!rotating) setRotateOpen(false);
        }}
        title="Generate a new webhook key?"
        subtitle="Use this if the old key was shared, leaked, or a phone was lost."
        tone="danger"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRotateOpen(false)}
              disabled={rotating}
              className="btn btn-secondary flex-1 sm:flex-none"
            >
              Keep current key
            </button>
            <button
              type="button"
              onClick={() => void handleRotate()}
              disabled={rotating}
              className="btn btn-danger flex-1 sm:flex-none"
            >
              {rotating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {rotating ? "Generating…" : "Generate new key"}
            </button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13.5px] leading-relaxed text-ink-soft">
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-negative" />
            <span>
              The old key stops working the moment you confirm — MacroDroid alerts sent with it get{" "}
              <span className="font-mono text-[12px] font-semibold text-ink">401 UNAUTHORIZED</span>.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-negative" />
            <span>
              The new key is shown above and pasted into the payload template automatically — copy the template into your
              MacroDroid HTTP Request action before the next sale.
            </span>
          </li>
          <li className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-negative" />
            <span>Sales and logs already in the ledger are not affected. The simulator console is cleared for the new key.</span>
          </li>
        </ul>
      </Modal>
    </div>
  );
}
