"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  Dices,
  Layers,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
  Store,
  WifiOff,
} from "lucide-react";
import { PandaLogo } from "@/components/ui/PandaLogo";
import { ApiError, apiFetch } from "@/lib/client-utils";

type Template = "carnival" | "blank";

const TEMPLATES: Array<{
  id: Template;
  title: string;
  badge?: string;
  body: string;
  points: string[];
  icon: typeof Dices;
}> = [
  {
    id: "carnival",
    title: "Carnival starter pack",
    badge: "Recommended",
    body: "Pre-loaded with the Panda Games menu. Every price and multiplier stays editable in Games & Setup.",
    points: ["Darts · ₹50–200 · 1.2× / 1.5× / 2×", "Cards · ₹50–200 · 1.5× / 3× / Exact Card ₹120 → 4×", "Squad ×3 · ₹40 each = ₹120 · 120+ pts → ₹60 each"],
    icon: Sparkles,
  },
  {
    id: "blank",
    title: "Start from blank",
    body: "An empty stall with only your profile. Add games, options and payout rules whenever you are ready.",
    points: ["No games pre-configured", "Build your own menu and payout notes", "Webhook, ledger and judge tools included"],
    icon: Layers,
  },
];

export function OnboardingClient({ userEmail }: { userEmail: string; userName: string | null }) {
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<Template>("carnival");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError("Give your stall a name of at least 2 characters.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const data = await apiFetch<{ ok: boolean; redirect?: string }>("/api/stalls", {
        method: "POST",
        body: JSON.stringify({ name: trimmed, template, currency: "INR" }),
      });
      window.location.assign(data.redirect || "/pos");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create your stall. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Even if the request fails, send the user back to login.
    }
    window.location.assign("/login");
  }

  return (
    <div className="relative min-h-dvh">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-6 sm:px-8">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-ink shadow-ink">
            <PandaLogo invert className="h-8 w-8" />
          </span>
          <div className="leading-tight">
            <p className="font-display text-lg font-black tracking-[-0.03em]">StallSync</p>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-ink-soft">Panda Games</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={signingOut}
          className="btn btn-ghost !px-3 !py-2 !text-xs"
          title={userEmail}
        >
          {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{userEmail}</span>
          Sign out
        </button>
      </header>

      <main className="mx-auto grid w-full max-w-5xl gap-6 px-4 pb-16 pt-2 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-8">
        <section className="px-1 pt-2 lg:pt-6">
          <span className="chip bg-primary-pale text-ink-deep">
            <Store className="h-3.5 w-3.5" /> Step 1 of 1
          </span>
          <h1 className="mt-4 font-display text-3xl font-black leading-[1.06] tracking-[-0.035em] sm:text-4xl">
            Set up your stall in under a minute.
          </h1>
          <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
            You&apos;re signed in and ready. Name your stall, pick how you want to start, and you&apos;ll land straight on the
            register.
          </p>

          <div className="mt-7 hidden space-y-3 lg:block">
            {[
              { icon: Dices, title: "Your menu, your rules", body: "Prices, options and payout multipliers stay fully editable." },
              { icon: WifiOff, title: "Built for patchy carnival signal", body: "Entries queue on the device and sync idempotently." },
              { icon: ShieldCheck, title: "Private webhook key", body: "A unique secret is generated for your stall's UPI alerts." },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-line/70 bg-surface p-3.5 shadow-card">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary-pale text-ink-deep">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-ink">{item.title}</p>
                    <p className="text-[13px] leading-relaxed text-ink-soft">{item.body}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card p-5 sm:p-7">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="field-label" htmlFor="stall-name">
                Stall name
              </label>
              <input
                id="stall-name"
                type="text"
                maxLength={80}
                placeholder="e.g. Sharma Games — Winter Carnival"
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input !py-3 !text-base"
                autoFocus
              />
              <p className="mt-1.5 text-xs text-ink-soft">Shown on the register, judge scorecard and CSV header.</p>
            </div>

            <div>
              <span className="field-label">Starting menu</span>
              <div className="grid gap-3" role="radiogroup" aria-label="Starting menu template">
                {TEMPLATES.map((option) => {
                  const selected = template === option.id;
                  const Icon = option.icon;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTemplate(option.id)}
                      className={`rounded-2xl border p-4 text-left transition ${
                        selected
                          ? "border-ink bg-primary-pale/70 shadow-sm ring-2 ring-ink/10"
                          : "border-line bg-surface hover:border-ink/25 hover:bg-surface-2"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
                            selected ? "bg-ink text-primary" : "bg-surface-2 text-ink-soft"
                          }`}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-display text-[15px] font-bold text-ink">{option.title}</p>
                            {option.badge ? (
                              <span className="chip bg-primary text-ink !px-2 !py-0.5 !text-[10px]">{option.badge}</span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{option.body}</p>
                          <ul className="mt-2.5 space-y-1">
                            {option.points.map((point) => (
                              <li key={point} className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-soft">
                                <Check className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${selected ? "text-ink-deep" : "text-ink-faint"}`} />
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <span
                          className={`mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border ${
                            selected ? "border-ink bg-ink text-primary" : "border-line bg-surface"
                          }`}
                        >
                          {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-surface-2 px-4 py-3 text-sm">
              <span className="text-ink-soft">Currency</span>
              <span className="font-semibold text-ink">
                INR <span className="text-ink-faint">· ₹ · editable in Setup</span>
              </span>
            </div>

            {error ? (
              <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral-soft px-3.5 py-3 text-sm font-medium text-negative-deep">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <button type="submit" disabled={submitting} className="btn btn-primary w-full !py-3.5 !text-[15px]">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-ink" />}
              {submitting ? "Setting up your stall…" : "Create my stall & open the register"}
              {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
