"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
  Zap,
} from "lucide-react";
import { PandaLogo } from "@/components/ui/PandaLogo";
import { ApiError, apiFetch, copyText } from "@/lib/client-utils";

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_TOKEN: "That sign-in link isn't valid. Request a fresh one below.",
  TOKEN_EXPIRED: "That sign-in link expired after 15 minutes. Request a fresh one below.",
  TOKEN_USED: "That sign-in link was already used. Request a fresh one below.",
  VERIFY_FAILED: "We couldn't verify that sign-in link. Request a fresh one below.",
};

const FEATURES = [
  {
    icon: Zap,
    title: "Auto-UPI detection",
    body: "MacroDroid forwards bank alerts; we parse amount, payer & UTR the moment money lands.",
    tone: "bg-primary text-ink",
  },
  {
    icon: Banknote,
    title: "Cash & manual UPI",
    body: "One-tap entries for walk-ins that stay idempotent even when the network drops.",
    tone: "bg-white/10 text-primary",
  },
  {
    icon: Users,
    title: "Squad ×3 & 4+1 free",
    body: "Bundles become three separate paid sales. Free plays never inflate revenue.",
    tone: "bg-white/10 text-primary",
  },
  {
    icon: ShieldCheck,
    title: "Audit-ready ledger",
    body: "Soft voids only, raw webhook logs, live judge scorecard and a clean CSV export.",
    tone: "bg-white/10 text-primary",
  },
];

const GAME_STRIPS = [
  { name: "Darts", meta: "₹50–200 · 1.2×–2×" },
  { name: "Cards", meta: "₹50–200 · up to 4×" },
  { name: "Squad", meta: "3 × ₹40 = ₹120" },
];

interface MagicLinkResponse {
  ok: boolean;
  emailed: boolean;
  email: string;
  expiresAt: string;
  devLink?: string;
  devToken?: string;
  message?: string;
}

export function LoginClient({ initialErrorCode }: { initialErrorCode: string | null }) {
  const [email, setEmail] = useState("");
  const [sendingLink, setSendingLink] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    initialErrorCode ? ERROR_MESSAGES[initialErrorCode] ?? "Sign-in failed. Please try again." : null,
  );
  const [magic, setMagic] = useState<MagicLinkResponse | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleDemo() {
    if (demoBusy) return;
    setDemoBusy(true);
    setError(null);
    try {
      const data = await apiFetch<{ ok: boolean; redirect?: string }>("/api/auth/demo", { method: "POST" });
      window.location.assign(data.redirect || "/pos");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.code === "DEMO_DISABLED"
            ? "Demo login is turned off on this deployment. Use a magic link instead."
            : err.message
          : "Could not open the demo stall. Please try again.",
      );
      setDemoBusy(false);
    }
  }

  async function handleMagicLink(event: FormEvent) {
    event.preventDefault();
    if (sendingLink) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError("Enter your email address to get a sign-in link.");
      return;
    }
    setSendingLink(true);
    setError(null);
    setMagic(null);
    try {
      const data = await apiFetch<MagicLinkResponse>("/api/auth/magic-link", {
        method: "POST",
        body: JSON.stringify({ email: trimmed }),
      });
      setMagic(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create a sign-in link. Please try again.");
    } finally {
      setSendingLink(false);
    }
  }

  async function copyLink() {
    if (!magic?.devLink) return;
    const ok = await copyText(magic.devLink);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="relative min-h-dvh lg:grid lg:grid-cols-[1.06fr_1fr]">
      {/* ── Brand / story panel ─────────────────────────────────────────── */}
      <aside className="relative overflow-hidden bg-ink text-white lg:sticky lg:top-0 lg:h-dvh">
        <div className="pointer-events-none absolute -right-24 -top-20 h-96 w-96 bg-[radial-gradient(closest-side,rgba(159,232,112,0.22),transparent)]" />
        <div className="pointer-events-none absolute -bottom-28 -left-16 h-80 w-80 bg-[radial-gradient(closest-side,rgba(159,232,112,0.12),transparent)]" />
        <div className="ticket-edge pointer-events-none absolute inset-0 opacity-55" />

        <div className="relative flex h-full flex-col px-6 pb-9 pt-7 sm:px-10 lg:px-14 lg:py-12">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                <PandaLogo invert className="h-8 w-8" />
              </span>
              <div className="leading-tight">
                <p className="font-display text-xl font-black tracking-[-0.03em]">StallSync</p>
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary">Panda Games</p>
              </div>
            </div>
            <span className="hidden items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/85 sm:inline-flex">
              <Ticket className="h-3.5 w-3.5 text-primary" />
              Stall OS
            </span>
          </div>

          <div className="mt-9 lg:mt-14">
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-primary">
              Kaleidoscope Winter Carnival · Live ledger
            </p>
            <h1 className="mt-4 max-w-xl font-display text-[2.15rem] font-black leading-[1.02] tracking-[-0.04em] sm:text-[2.8rem] lg:text-[3.65rem]">
              Every sale. Every UPI credit. <span className="text-primary">One calm ledger.</span>
            </h1>
            <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-white/65 sm:text-base">
              Run the stall from your phone. Tap in cash and manual UPI, let MacroDroid forward bank alerts so UPI credits log
              themselves, and hand the judge a live scorecard they can trust.
            </p>
          </div>

          <div className="mt-8 hidden gap-3 sm:grid sm:grid-cols-2">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-3xl border border-white/10 bg-white/[0.055] p-4 transition hover:border-primary/35 hover:bg-white/[0.08]"
                >
                  <span className={`inline-grid h-9 w-9 place-items-center rounded-xl ${feature.tone}`}>
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
                  </span>
                  <p className="mt-3 font-display text-[15px] font-bold tracking-tight">{feature.title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-white/60">{feature.body}</p>
                </div>
              );
            })}
          </div>

          <div className="relative mt-8 hidden rounded-3xl border border-white/10 bg-white/[0.055] p-5 lg:block">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-white/50">Tonight&apos;s carnival menu</p>
                <p className="mt-1.5 font-display text-xl font-black tracking-[-0.025em]">Three games. Built-in payouts.</p>
              </div>
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary text-ink">
                <Sparkles className="h-5 w-5" />
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {GAME_STRIPS.map((game) => (
                <div key={game.name} className="rounded-2xl bg-ink/60 px-3 py-3 ring-1 ring-white/10">
                  <p className="font-display text-sm font-bold text-primary">{game.name}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-white/55">{game.meta}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2.5 text-xs font-medium text-white/60">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-primary opacity-60 motion-safe:animate-live-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
              </span>
              PIN-protected demo stall, macro templates and a live webhook simulator are included.
            </div>
          </div>
        </div>
      </aside>

      {/* ── Sign-in card ────────────────────────────────────────────────── */}
      <main className="relative flex items-center justify-center px-4 pb-12 pt-4 sm:px-8 lg:py-12">
        <div className="w-full max-w-md">
          <div className="card p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                <KeyRound className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink-soft">Owner sign in</p>
                <h2 className="font-display text-[28px] font-black leading-tight tracking-[-0.03em] text-ink">Open your stall</h2>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">
              Explore the seeded Panda Games carnival instantly, or sign in with a one-time email link to set up your own stall.
            </p>

            {error ? (
              <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral-soft px-3.5 py-3 text-sm font-medium text-negative-deep">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <button
              type="button"
              onClick={handleDemo}
              disabled={demoBusy || sendingLink}
              className="btn btn-primary mt-5 w-full !px-4 !py-3.5 !text-[15px] sm:!px-6"
            >
              {demoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-ink" />}
              {demoBusy ? "Opening the demo stall…" : "Enter the Panda Games demo stall"}
              {!demoBusy ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
            <p className="mt-2 text-center text-xs text-ink-soft">
              One tap · seeded with live-style UPI, cash, Squad &amp; free-play data
            </p>

            <div className="my-6 flex items-center gap-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-ink-faint">or use a magic link</span>
              <span className="h-px flex-1 bg-line" />
            </div>

            <form onSubmit={handleMagicLink} className="space-y-3">
              <div>
                <label className="field-label" htmlFor="login-email">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
                  <input
                    id="login-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    placeholder="owner@yourstall.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="input !py-3 !pl-10"
                  />
                </div>
              </div>
              <button type="submit" disabled={sendingLink || demoBusy} className="btn btn-secondary w-full !py-3">
                {sendingLink ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                {sendingLink ? "Creating your link…" : "Email me a sign-in link"}
              </button>
            </form>

            {magic?.devLink ? (
              <div className="mt-4 rounded-2xl border border-primary/45 bg-primary-pale/70 p-4 motion-safe:animate-fade-up">
                <p className="flex items-center gap-1.5 text-sm font-bold text-ink-deep">
                  <Check className="h-4 w-4" /> One-time sign-in link ready
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-deep/80">
                  Email delivery isn&apos;t configured on this deployment, so your single-use link is shown here. It expires in 15
                  minutes and works once.
                </p>
                <div className="mt-3 flex gap-2">
                  <a href={magic.devLink} className="btn btn-primary flex-1 !rounded-full !py-2.5 !text-sm">
                    <ExternalLink className="h-4 w-4" /> Sign in now
                  </a>
                  <button type="button" onClick={copyLink} className="btn btn-secondary !rounded-full !px-3.5" aria-label="Copy sign-in link">
                    {copied ? <Check className="h-4 w-4 text-positive-deep" /> : <Copy className="h-4 w-4" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="mt-2 truncate font-mono text-[10px] text-ink-deep/60" title={magic.devLink}>
                  {magic.devLink}
                </p>
              </div>
            ) : null}

            {magic && magic.emailed ? (
              <div className="mt-4 rounded-2xl border border-primary/45 bg-primary-pale/70 p-4 text-sm text-ink-deep motion-safe:animate-fade-up">
                <p className="font-bold">Check your inbox</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-deep/80">
                  We sent a single-use sign-in link to <span className="font-semibold">{magic.email}</span>. It expires in 15
                  minutes.
                </p>
              </div>
            ) : null}
          </div>

          <p className="mt-5 text-center text-xs leading-relaxed text-ink-soft">
            Built for busy carnival nights — installs to your home screen, keeps selling offline, and never deletes a ledger row.
          </p>
        </div>
      </main>
    </div>
  );
}
