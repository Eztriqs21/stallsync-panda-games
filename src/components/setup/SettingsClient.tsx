"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Gamepad2,
  Loader2,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Store,
  Ticket,
  Trash2,
  Users,
  Webhook,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ApiError, apiFetch, cn, formatINR } from "@/lib/client-utils";
import type { GameDTO, StallDTO, VariantDTO } from "@/lib/types";

/* ── Draft model ─────────────────────────────────────────────────────────── */

interface VariantDraft {
  key: string;
  name: string;
  selectable: boolean;
  fixedAmount: string;
  minAmount: string;
  maxAmount: string;
  multiplier: string;
  payoutNote: string;
}

interface GameDraft {
  name: string;
  description: string;
  rulesText: string;
  minAmount: string;
  maxAmount: string;
  defaultAmount: string;
  isSquadBundle: boolean;
  bundleCount: string;
  sortOrder: string;
  active: boolean;
  variants: VariantDraft[];
}

interface VariantFieldErrors {
  name?: string;
  fixedAmount?: string;
  minAmount?: string;
  maxAmount?: string;
  multiplier?: string;
  payoutNote?: string;
}

interface DraftErrors {
  name?: string;
  description?: string;
  rulesText?: string;
  minAmount?: string;
  maxAmount?: string;
  defaultAmount?: string;
  bundleCount?: string;
  sortOrder?: string;
  variants: Record<string, VariantFieldErrors>;
}

type DraftErrorField = Exclude<keyof DraftErrors, "variants">;
type TextDraftField = "name" | "description" | "rulesText" | "minAmount" | "maxAmount" | "defaultAmount" | "bundleCount" | "sortOrder";

interface GamePayload {
  name: string;
  description: string;
  rulesText: string;
  minAmount: number;
  maxAmount: number;
  defaultAmount: number;
  isSquadBundle: boolean;
  bundleCount: number;
  sortOrder: number;
  active: boolean;
  variants: Array<{
    name: string;
    selectable: boolean;
    minAmount: number;
    maxAmount: number;
    fixedAmount: number | null;
    multiplier: number;
    payoutNote: string;
    sortOrder: number;
  }>;
}

/* ── Pure helpers ────────────────────────────────────────────────────────── */

let draftKeySeq = 0;
function nextDraftKey(): string {
  draftKeySeq += 1;
  return `vd_${draftKeySeq}`;
}

function emptyErrors(): DraftErrors {
  return { variants: {} };
}

function digitsOnly(raw: string, maxLength: number): string {
  return raw.replace(/[^\d]/g, "").slice(0, maxLength);
}

function sanitizeDecimal(raw: string): string {
  let out = "";
  let hasDot = false;
  for (const ch of raw.replace(/,/g, ".")) {
    if (ch >= "0" && ch <= "9") out += ch;
    else if (ch === "." && !hasDot) {
      out += ".";
      hasDot = true;
    }
  }
  return out.slice(0, 6);
}

function parseWhole(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function formatMultiplier(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

function variantRangeLabel(variant: VariantDTO): string {
  if (variant.fixedAmount !== null) return `Fixed ${formatINR(variant.fixedAmount)}`;
  if (variant.minAmount === variant.maxAmount) return formatINR(variant.minAmount);
  return `${formatINR(variant.minAmount)}–${formatINR(variant.maxAmount)}`;
}

function gameRangeLabel(game: GameDTO): string {
  if (game.isSquadBundle) return `${formatINR(game.defaultAmount)} × ${game.bundleCount} friends`;
  if (game.minAmount === game.maxAmount) return `${formatINR(game.minAmount)} fixed stake`;
  return `${formatINR(game.minAmount)}–${formatINR(game.maxAmount)} per play`;
}

function freePlayEligible(game: GameDTO): boolean {
  return game.active && !game.isSquadBundle && game.minAmount <= 50;
}

function inputClass(hasError?: boolean): string {
  return cn("input !py-2", hasError && "!border-negative focus:!border-negative focus:!ring-negative/15");
}

function draftFromGame(game: GameDTO | null, nextSortOrder = 1): GameDraft {
  if (!game) {
    return {
      name: "",
      description: "",
      rulesText: "",
      minAmount: "50",
      maxAmount: "200",
      defaultAmount: "50",
      isSquadBundle: false,
      bundleCount: "3",
      sortOrder: String(nextSortOrder),
      active: true,
      variants: [],
    };
  }
  return {
    name: game.name,
    description: game.description,
    rulesText: game.rulesText,
    minAmount: String(game.minAmount),
    maxAmount: String(game.maxAmount),
    defaultAmount: String(game.defaultAmount),
    isSquadBundle: game.isSquadBundle,
    bundleCount: String(game.bundleCount),
    sortOrder: String(game.sortOrder),
    active: game.active,
    variants: game.variants.map((variant) => ({
      key: nextDraftKey(),
      name: variant.name,
      selectable: variant.selectable,
      fixedAmount: variant.fixedAmount !== null ? String(variant.fixedAmount) : "",
      minAmount: String(variant.minAmount),
      maxAmount: String(variant.maxAmount),
      multiplier: formatMultiplier(variant.multiplier),
      payoutNote: variant.payoutNote,
    })),
  };
}

/** Mirrors the server's validateGameInput so mistakes are caught before the round-trip. */
function buildPayload(draft: GameDraft): { payload: GamePayload | null; errors: DraftErrors } {
  const errors: DraftErrors = { variants: {} };
  let ok = true;

  const name = draft.name.trim();
  if (!name) {
    errors.name = "Game name is required.";
    ok = false;
  } else if (name.length > 40) {
    errors.name = "Keep the name to 40 characters or fewer.";
    ok = false;
  } else if (name.toLowerCase() === "unassigned") {
    errors.name = "\u201CUnassigned\u201D is reserved for walk-in entries.";
    ok = false;
  }

  const description = draft.description.trim();
  if (description.length > 120) {
    errors.description = "Keep the description to 120 characters or fewer.";
    ok = false;
  }

  const rulesText = draft.rulesText.trim();
  if (rulesText.length > 500) {
    errors.rulesText = "Keep the rules to 500 characters or fewer.";
    ok = false;
  }

  const minAmount = parseWhole(draft.minAmount);
  if (minAmount === null || minAmount < 1 || minAmount > 50000) {
    errors.minAmount = "Whole rupees, 1–50,000.";
    ok = false;
  }
  const maxAmount = parseWhole(draft.maxAmount);
  if (maxAmount === null || maxAmount < 1 || maxAmount > 50000) {
    errors.maxAmount = "Whole rupees, 1–50,000.";
    ok = false;
  }
  if (minAmount !== null && maxAmount !== null && minAmount >= 1 && maxAmount <= 50000 && maxAmount < minAmount) {
    errors.maxAmount = "Max must be at least the minimum.";
    ok = false;
  }
  const defaultAmount = parseWhole(draft.defaultAmount);
  if (defaultAmount === null || defaultAmount < 1 || defaultAmount > 50000) {
    errors.defaultAmount = "Whole rupees, 1–50,000.";
    ok = false;
  } else if (
    minAmount !== null &&
    maxAmount !== null &&
    minAmount >= 1 &&
    maxAmount <= 50000 &&
    minAmount <= maxAmount &&
    (defaultAmount < minAmount || defaultAmount > maxAmount)
  ) {
    errors.defaultAmount = "Default must sit between min and max.";
    ok = false;
  }

  let bundleCount = 1;
  if (draft.isSquadBundle) {
    const parsedCount = parseWhole(draft.bundleCount);
    if (parsedCount === null || parsedCount < 2 || parsedCount > 10) {
      errors.bundleCount = "Whole number of friends, 2–10.";
      ok = false;
    } else {
      bundleCount = parsedCount;
    }
  }

  const sortOrder = parseWhole(draft.sortOrder);
  if (sortOrder === null || sortOrder > 9999) {
    errors.sortOrder = "Whole number, 0–9999.";
    ok = false;
  }

  const seen = new Map<string, number>();
  const variants: GamePayload["variants"] = [];
  draft.variants.forEach((variant, index) => {
    const vErrors: VariantFieldErrors = {};
    const vName = variant.name.trim();
    if (!vName) {
      vErrors.name = "Option name is required.";
    } else if (vName.length > 40) {
      vErrors.name = "Keep the option name to 40 characters or fewer.";
    } else {
      const lowered = vName.toLowerCase();
      if (seen.has(lowered)) {
        vErrors.name = `Duplicate of option ${seen.get(lowered)! + 1}.`;
      } else {
        seen.set(lowered, index);
      }
    }

    const payoutNote = variant.payoutNote.trim();
    if (payoutNote.length > 80) vErrors.payoutNote = "Keep the payout note to 80 characters or fewer.";

    const fixedRaw = variant.fixedAmount.trim();
    let fixedAmount: number | null = null;
    let vMin: number | null = null;
    let vMax: number | null = null;
    if (fixedRaw !== "") {
      const parsedFixed = parseWhole(fixedRaw);
      if (parsedFixed === null || parsedFixed < 1 || parsedFixed > 50000) {
        vErrors.fixedAmount = "Whole rupees, 1–50,000.";
      } else {
        fixedAmount = parsedFixed;
        vMin = parsedFixed;
        vMax = parsedFixed;
      }
    } else {
      vMin = parseWhole(variant.minAmount);
      if (vMin === null || vMin < 1 || vMin > 50000) {
        vErrors.minAmount = "Whole rupees, 1–50,000.";
        vMin = null;
      }
      vMax = parseWhole(variant.maxAmount);
      if (vMax === null || vMax < 1 || vMax > 50000) {
        vErrors.maxAmount = "Whole rupees, 1–50,000.";
        vMax = null;
      }
      if (vMin !== null && vMax !== null && vMax < vMin) vErrors.maxAmount = "Max must be at least the minimum.";
    }

    const multRaw = variant.multiplier.trim().replace(/,/g, ".").replace(/x$/i, "");
    let multiplier = Number.NaN;
    if (!/^\d+(\.\d+)?$/.test(multRaw)) {
      vErrors.multiplier = "Number like 1.5.";
    } else {
      const rounded = Math.round(Number(multRaw) * 1000) / 1000;
      if (!Number.isFinite(rounded) || rounded <= 0 || rounded > 100) {
        vErrors.multiplier = "Between 0.001 and 100.";
      } else {
        multiplier = rounded;
      }
    }

    const rowOk = Object.keys(vErrors).length === 0;
    if (!rowOk) ok = false;
    errors.variants[variant.key] = vErrors;
    if (rowOk && vMin !== null && vMax !== null) {
      variants.push({
        name: vName,
        selectable: variant.selectable,
        minAmount: vMin,
        maxAmount: vMax,
        fixedAmount,
        multiplier,
        payoutNote,
        sortOrder: index + 1,
      });
    }
  });

  if (!ok || minAmount === null || maxAmount === null || defaultAmount === null || sortOrder === null) {
    return { payload: null, errors };
  }

  return {
    payload: {
      name,
      description,
      rulesText,
      minAmount,
      maxAmount,
      defaultAmount,
      isSquadBundle: draft.isSquadBundle,
      bundleCount,
      sortOrder,
      active: draft.active,
      variants,
    },
    errors,
  };
}

function countDraftErrors(errors: DraftErrors): number {
  let count = 0;
  const fields: DraftErrorField[] = ["name", "description", "rulesText", "minAmount", "maxAmount", "defaultAmount", "bundleCount", "sortOrder"];
  for (const field of fields) {
    if (errors[field]) count += 1;
  }
  for (const variantErrors of Object.values(errors.variants)) {
    count += Object.keys(variantErrors).length;
  }
  return count;
}

/* ── Small building blocks ───────────────────────────────────────────────── */

function FormField({
  label,
  htmlFor,
  error,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label !mb-1">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[11.5px] font-semibold leading-snug text-negative-deep">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] leading-snug text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h3 className="font-display text-[15px] font-extrabold tracking-[-0.02em] text-ink">{title}</h3>
      {hint ? <span className="text-[11px] text-ink-faint">{hint}</span> : null}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25",
        checked ? "border-ink/25 bg-primary-pale/60" : "border-line bg-surface-2/50 hover:bg-surface-2",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
          checked ? "bg-ink" : "bg-ink-faint/40",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 grid h-4 w-4 place-items-center rounded-full bg-white shadow-sm transition-all",
            checked ? "left-[18px]" : "left-0.5",
          )}
        >
          {checked ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
        </span>
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-bold leading-tight text-ink">{label}</span>
        <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-soft">{description}</span>
      </span>
    </button>
  );
}

/* ── Game card ───────────────────────────────────────────────────────────── */

function GameCard({
  game,
  toggling,
  onToggle,
  onEdit,
}: {
  game: GameDTO;
  toggling: boolean;
  onToggle: (game: GameDTO) => void;
  onEdit: (game: GameDTO) => void;
}) {
  const eligible = freePlayEligible(game);
  return (
    <article
      className={cn("card overflow-hidden transition", !game.active && "bg-surface-2/70")}
      aria-label={game.name}
    >
      <div className="flex flex-wrap items-start gap-3 p-4 sm:p-5">
        <span
          className={cn(
            "grid h-11 w-11 shrink-0 place-items-center rounded-2xl",
            game.isSquadBundle ? "bg-berry-soft text-berry" : "bg-leaf text-forest",
            !game.active && "opacity-60",
          )}
        >
          {game.isSquadBundle ? <Users className="h-5 w-5" strokeWidth={2.2} /> : <Gamepad2 className="h-5 w-5" strokeWidth={2.2} />}
        </span>

        <div className="min-w-[170px] flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className={cn("mr-0.5 font-display text-[19px] font-extrabold leading-tight tracking-[-0.02em]", game.active ? "text-ink" : "text-ink-soft")}>
              {game.name}
            </h3>
            {game.isSquadBundle ? (
              <span className="chip bg-berry-soft !px-2 !py-0.5 !text-[10px] text-berry">
                <Users className="h-3 w-3" /> Squad ×{game.bundleCount}
              </span>
            ) : null}
            {eligible ? (
              <span className="chip bg-leaf !px-2 !py-0.5 !text-[10px] text-forest">
                <Ticket className="h-3 w-3" /> 4+1 free play
              </span>
            ) : null}
            {!game.active ? (
              <span className="chip bg-surface-2 !px-2 !py-0.5 !text-[10px] text-ink-soft ring-1 ring-line">Hidden from POS</span>
            ) : null}
          </div>

          {game.description ? (
            <p className="mt-0.5 text-[12.5px] leading-snug text-ink-soft">{game.description}</p>
          ) : null}

          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-medium text-ink-soft">
            <span className="font-bold text-ink">{gameRangeLabel(game)}</span>
            <span aria-hidden className="text-ink-faint">
              ·
            </span>
            <span>Default {formatINR(game.defaultAmount)}</span>
            {game.isSquadBundle ? (
              <>
                <span aria-hidden className="text-ink-faint">
                  ·
                </span>
                <span>{formatINR(game.defaultAmount * game.bundleCount)} collected per tap</span>
              </>
            ) : null}
            <span aria-hidden className="text-ink-faint">
              ·
            </span>
            <span>Order #{game.sortOrder}</span>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onToggle(game)}
            disabled={toggling}
            aria-label={game.active ? `Hide ${game.name} from the POS` : `Enable ${game.name} at the POS`}
            title={game.active ? "Hide from POS (history is kept)" : "Enable at POS"}
            className={cn(
              "grid h-9 w-9 place-items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25 disabled:opacity-60",
              game.active
                ? "border-line bg-surface text-ink-soft hover:border-coral/40 hover:bg-coral-soft hover:text-negative-deep"
                : "border-line bg-surface-2 text-ink hover:bg-ink hover:text-primary",
            )}
          >
            {toggling ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" strokeWidth={2.3} />}
          </button>
          <button type="button" onClick={() => onEdit(game)} className="btn btn-secondary !px-3 !py-2 !text-[12.5px]">
            <Pencil className="h-3.5 w-3.5 text-ink" /> Edit
          </button>
        </div>
      </div>

      {game.rulesText ? (
        <p className="border-t border-line/60 bg-surface-2/50 px-4 py-2.5 text-[12px] leading-relaxed text-ink-soft sm:px-5">{game.rulesText}</p>
      ) : null}

      {game.variants.length > 0 ? (
        <div className="border-t border-line/60 px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-faint">Payout options</p>
            <span className="text-[11px] font-medium text-ink-faint">
              {game.variants.length} {game.variants.length === 1 ? "option" : "options"}
            </span>
          </div>
          <ul className="mt-2 grid gap-1.5">
            {game.variants.map((variant) => (
              <li
                key={variant.id}
                className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-line/70 bg-surface-2/60 px-3 py-2 text-[12px]"
              >
                <span className="font-bold text-ink">{variant.name}</span>
                <span className="rounded-full bg-ink px-2 py-0.5 font-mono text-[10.5px] font-bold text-primary">
                  {formatMultiplier(variant.multiplier)}×
                </span>
                <span className="font-medium text-ink-soft">{variantRangeLabel(variant)}</span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-bold",
                    variant.selectable ? "bg-leaf text-forest" : "bg-surface text-ink-faint ring-1 ring-line",
                  )}
                >
                  {variant.selectable ? "POS choice" : "Payout ref"}
                </span>
                {variant.payoutNote ? (
                  <span className="w-full text-[11px] leading-snug text-ink-faint sm:ml-auto sm:w-auto sm:text-right">{variant.payoutNote}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </article>
  );
}

/* ── Main client ─────────────────────────────────────────────────────────── */

export function SettingsClient({ stall, initialGames }: { stall: StallDTO; initialGames: GameDTO[] }) {
  const router = useRouter();
  const toast = useToast();

  // Server data mirrors
  const [games, setGames] = useState<GameDTO[]>(initialGames);
  useEffect(() => {
    setGames(initialGames);
  }, [initialGames]);

  // Stall profile form
  const [profileName, setProfileName] = useState(stall.name);
  const [profileCurrency, setProfileCurrency] = useState(stall.currency);
  const [profileSaving, setProfileSaving] = useState(false);
  useEffect(() => {
    setProfileName(stall.name);
    setProfileCurrency(stall.currency);
  }, [stall.name, stall.currency]);

  const profileNameTrim = profileName.trim();
  const profileCurrencyNorm = profileCurrency.trim().toUpperCase();
  const profileDirty = profileNameTrim !== stall.name || profileCurrencyNorm !== stall.currency;
  const profileValid = profileNameTrim.length >= 2 && profileNameTrim.length <= 80 && /^[A-Z]{3}$/.test(profileCurrencyNorm);

  // Active toggle tracking
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<GameDTO | null>(null);
  const [draft, setDraft] = useState<GameDraft>(() => draftFromGame(null));
  const [initialDraft, setInitialDraft] = useState("");
  const [draftErrors, setDraftErrors] = useState<DraftErrors>(emptyErrors);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);

  const dirty = editorOpen && JSON.stringify(draft) !== initialDraft;

  /* ── Stall profile ── */

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileSaving) return;
    if (!profileValid) {
      toast.error("Check the stall name (2–80 chars) and currency (3 letters, e.g. INR).");
      return;
    }
    setProfileSaving(true);
    try {
      const res = await apiFetch<{ ok: true; stall: StallDTO }>("/api/stall", {
        method: "PATCH",
        body: JSON.stringify({ name: profileNameTrim, currency: profileCurrencyNorm }),
      });
      setProfileName(res.stall.name);
      setProfileCurrency(res.stall.currency);
      toast.success("Stall profile saved.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not save the stall profile. Please try again.");
    } finally {
      setProfileSaving(false);
    }
  }

  function resetProfile() {
    setProfileName(stall.name);
    setProfileCurrency(stall.currency);
  }

  /* ── Active toggle ── */

  async function handleToggleActive(game: GameDTO) {
    if (togglingId) return;
    const nextActive = !game.active;
    setTogglingId(game.id);
    try {
      const res = await apiFetch<{ ok: true; game: GameDTO }>(`/api/games/${encodeURIComponent(game.id)}`, {
        method: "PATCH",
        body: JSON.stringify({ active: nextActive }),
      });
      setGames((prev) => prev.map((item) => (item.id === res.game.id ? res.game : item)));
      toast.success(
        nextActive
          ? `"${res.game.name}" is back on the register.`
          : `"${res.game.name}" hidden from new sales — its history stays in the ledger.`,
      );
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not update the game. Please try again.");
    } finally {
      setTogglingId(null);
    }
  }

  /* ── Editor open / close ── */

  function openCreate() {
    const nextOrder = games.reduce((max, game) => Math.max(max, game.sortOrder), 0) + 1;
    const fresh = draftFromGame(null, nextOrder);
    setEditing(null);
    setDraft(fresh);
    setInitialDraft(JSON.stringify(fresh));
    setDraftErrors(emptyErrors());
    setFormError(null);
    setDiscardOpen(false);
    setEditorOpen(true);
  }

  function openEdit(game: GameDTO) {
    const fresh = draftFromGame(game);
    setEditing(game);
    setDraft(fresh);
    setInitialDraft(JSON.stringify(fresh));
    setDraftErrors(emptyErrors());
    setFormError(null);
    setDiscardOpen(false);
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setDiscardOpen(false);
    setEditing(null);
    setFormError(null);
    setDraftErrors(emptyErrors());
  }

  function requestCloseEditor() {
    if (saving) return;
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    closeEditor();
  }

  /* ── Draft updates ── */

  function clearDraftError(field: DraftErrorField) {
    setDraftErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function setTextField(field: TextDraftField, value: string) {
    setDraft((prev) => ({ ...prev, [field]: value }));
    clearDraftError(field);
    setFormError(null);
  }

  function setBoolField(field: "isSquadBundle" | "active", value: boolean) {
    setDraft((prev) => ({ ...prev, [field]: value }));
    if (field === "isSquadBundle") clearDraftError("bundleCount");
    setFormError(null);
  }

  function addVariant() {
    const min = Math.min(Math.max(parseWhole(draft.minAmount) ?? 50, 1), 50000);
    const max = Math.min(Math.max(parseWhole(draft.maxAmount) ?? 200, min), 50000);
    const row: VariantDraft = {
      key: nextDraftKey(),
      name: "",
      selectable: true,
      fixedAmount: "",
      minAmount: String(min),
      maxAmount: String(max),
      multiplier: "1.5",
      payoutNote: "",
    };
    setDraft((prev) => ({ ...prev, variants: [...prev.variants, row] }));
    setFormError(null);
  }

  function updateVariant(key: string, patch: Partial<VariantDraft>) {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((variant) => (variant.key === key ? { ...variant, ...patch } : variant)),
    }));
    setDraftErrors((prev) => {
      const existing = prev.variants[key];
      if (!existing) return prev;
      const nextErrors: VariantFieldErrors = { ...existing };
      for (const field of Object.keys(patch)) {
        if (field in nextErrors) delete nextErrors[field as keyof VariantFieldErrors];
      }
      return { ...prev, variants: { ...prev.variants, [key]: nextErrors } };
    });
    setFormError(null);
  }

  function removeVariant(key: string) {
    setDraft((prev) => ({ ...prev, variants: prev.variants.filter((variant) => variant.key !== key) }));
    setDraftErrors((prev) => {
      const nextVariants = { ...prev.variants };
      delete nextVariants[key];
      return { ...prev, variants: nextVariants };
    });
    setFormError(null);
  }

  function handleFixedChange(variant: VariantDraft, raw: string) {
    const digits = digitsOnly(raw, 5);
    updateVariant(variant.key, digits ? { fixedAmount: digits, minAmount: digits, maxAmount: digits } : { fixedAmount: "" });
  }

  /* ── Submit game ── */

  async function handleEditorSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const { payload, errors } = buildPayload(draft);
    setDraftErrors(errors);
    if (!payload) {
      const errorCount = countDraftErrors(errors);
      setFormError(`Please fix ${errorCount} highlighted ${errorCount === 1 ? "field" : "fields"} before saving.`);
      toast.error("Check the highlighted fields.");
      window.requestAnimationFrame(() => {
        const firstInvalid = document.querySelector<HTMLElement>("#game-editor-form [aria-invalid='true']");
        firstInvalid?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      const url = editing ? `/api/games/${encodeURIComponent(editing.id)}` : "/api/games";
      const res = await apiFetch<{ ok: true; game: GameDTO }>(url, {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      setGames((prev) => {
        const exists = prev.some((game) => game.id === res.game.id);
        const next = exists ? prev.map((game) => (game.id === res.game.id ? res.game : game)) : [...prev, res.game];
        return next.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      });
      toast.success(editing ? `"${res.game.name}" updated for future sales.` : `"${res.game.name}" added to the stall menu.`);
      setSaving(false);
      closeEditor();
      router.refresh();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "Could not save the game. Please try again.";
      setFormError(message);
      toast.error(message);
      setSaving(false);
    }
  }

  /* ── Derived display values ── */

  const activeCount = games.filter((game) => game.active).length;
  const inactiveCount = games.length - activeCount;
  const optionCount = games.reduce((total, game) => total + game.variants.length, 0);

  const squadPreviewDefault = parseWhole(draft.defaultAmount);
  const squadPreviewCount = parseWhole(draft.bundleCount);
  const squadPreviewValid =
    squadPreviewDefault !== null &&
    squadPreviewDefault >= 1 &&
    squadPreviewDefault <= 50000 &&
    squadPreviewCount !== null &&
    squadPreviewCount >= 2 &&
    squadPreviewCount <= 10;

  const draftMin = parseWhole(draft.minAmount);
  const draftFreePlayHint =
    draft.isSquadBundle
      ? "Squad bundles are excluded from 4+1 free plays."
      : draftMin !== null && draftMin <= 50
        ? "Eligible for 4+1 free play (starts at ₹50 or less)."
        : "Not eligible for 4+1 free play — minimum stake is above ₹50.";

  const errorCount = countDraftErrors(draftErrors);

  return (
    <div className="motion-safe:animate-fade-up">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3 sm:mb-5">
        <div>
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-ink-soft">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full rounded-full bg-positive opacity-50 motion-safe:animate-live-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-positive" />
            </span>
            Stall configuration
          </p>
          <h1 className="mt-1.5 font-display text-[28px] font-black tracking-[-0.035em] text-ink sm:text-[34px]">Games &amp; setup</h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            Shape the stall menu for this tenant: games, stake limits, payout options and bundle rules. Every sale stores its
            own snapshot, so edits here only change future tickets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/webhooks" className="btn btn-secondary !px-3.5 !py-2.5 !text-[13px]">
            <Webhook className="h-4 w-4 text-ink" /> Webhook setup
          </Link>
          <button type="button" onClick={openCreate} className="btn btn-primary !px-4 !py-2.5 !text-[13px]">
            <Plus className="h-4 w-4 text-ink" /> Add game
          </button>
        </div>
      </header>

      <div className="grid items-start gap-4 xl:grid-cols-12 xl:gap-5">
        {/* ── Main: game menu ─────────────────────────────────────────────── */}
        <section className="min-w-0 xl:col-span-8" aria-label="Game menu">
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-ink-soft">
                <Gamepad2 className="h-3.5 w-3.5" /> Stall menu
              </p>
              <h2 className="mt-0.5 font-display text-[21px] font-extrabold tracking-[-0.025em] text-ink">Games &amp; payout options</h2>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-ink-soft">
              <span className="rounded-full border border-line bg-surface px-2.5 py-1">{activeCount} active</span>
              {inactiveCount > 0 ? (
                <span className="rounded-full border border-line bg-surface px-2.5 py-1">{inactiveCount} hidden</span>
              ) : null}
              <span className="rounded-full border border-line bg-surface px-2.5 py-1">
                {optionCount} {optionCount === 1 ? "option" : "options"}
              </span>
            </div>
          </div>

          {games.length === 0 ? (
            <div className="card px-5 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                <Gamepad2 className="h-6 w-6" strokeWidth={2.2} />
              </span>
              <h3 className="mt-3 font-display text-lg font-extrabold tracking-[-0.02em] text-ink">No games on the menu yet</h3>
              <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
                Add your first game with its stake limits and payout options — it appears in the register the moment you save.
              </p>
              <button type="button" onClick={openCreate} className="btn btn-primary mt-4 !px-4 !py-2.5 !text-[13px]">
                <Plus className="h-4 w-4 text-ink" /> Add your first game
              </button>
            </div>
          ) : (
            <>
              <ul className="space-y-3 sm:space-y-4">
                {games.map((game) => (
                  <li key={game.id}>
                    <GameCard
                      game={game}
                      toggling={togglingId === game.id}
                      onToggle={(item) => void handleToggleActive(item)}
                      onEdit={openEdit}
                    />
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={openCreate}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-3xl border border-dashed border-line bg-surface/60 px-4 py-3.5 text-[13px] font-bold text-ink-soft transition hover:border-primary hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
              >
                <Plus className="h-4 w-4" /> Add another game
              </button>
            </>
          )}
        </section>

        {/* ── Side: stall profile, webhook, rules ─────────────────────────── */}
        <div className="min-w-0 space-y-4 xl:col-span-4 xl:space-y-5">
          {/* Stall profile */}
          <section className="card overflow-hidden" aria-label="Stall profile">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary-pale text-ink-deep">
                <Store className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Stall profile</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Name &amp; currency</h2>
              </div>
            </div>
            <form onSubmit={handleSaveProfile} className="space-y-3 px-4 py-4 sm:px-5" noValidate>
              <FormField label="Stall name" htmlFor="stall-name">
                <input
                  id="stall-name"
                  className="input"
                  value={profileName}
                  onChange={(event) => setProfileName(event.target.value)}
                  maxLength={80}
                  autoComplete="organization"
                  placeholder="e.g. Panda Games · Winter Carnival"
                />
              </FormField>
              <FormField
                label="Currency code"
                htmlFor="stall-currency"
                hint="3-letter ISO code stored with the stall and used in CSV exports."
              >
                <input
                  id="stall-currency"
                  className="input font-mono uppercase tracking-[0.12em]"
                  value={profileCurrency}
                  onChange={(event) => setProfileCurrency(event.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3))}
                  maxLength={3}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="INR"
                />
              </FormField>
              {profileDirty && !profileValid ? (
                <p className="text-[11.5px] font-semibold leading-snug text-negative-deep">
                  Name needs 2–80 characters; currency needs 3 letters (e.g. INR).
                </p>
              ) : null}
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetProfile}
                  disabled={!profileDirty || profileSaving}
                  className="btn btn-ghost !px-2.5 !py-2 !text-[12.5px]"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
                <button type="submit" disabled={!profileDirty || !profileValid || profileSaving} className="btn btn-primary !px-4 !py-2.5 !text-[13px]">
                  {profileSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4 text-ink" />}
                  Save profile
                </button>
              </div>
            </form>
          </section>

          {/* Webhook connection */}
          <section className="card overflow-hidden" aria-label="Auto-UPI webhook">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-berry-soft text-berry">
                <Webhook className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">Auto-UPI</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">Webhook connection</h2>
              </div>
            </div>
            <div className="space-y-3 px-4 py-4 sm:px-5">
              <div className="rounded-2xl border border-line/80 bg-surface-2/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-soft">Active key prefix</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-leaf px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-forest">
                    <Check className="h-3 w-3" /> Live
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[12.5px] font-semibold text-ink">{stall.webhookSecretPrefix}…</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
                  MacroDroid posts UPI notifications to <span className="font-mono text-[11px] text-ink">/api/webhooks/upi</span>. Test presets,
                  copy the MacroDroid template or rotate the key on the webhook page.
                </p>
              </div>
              <Link href="/webhooks" className="btn btn-secondary w-full !py-2.5 !text-[13px]">
                <Webhook className="h-4 w-4 text-ink" /> Open webhook setup <ArrowRight className="ml-auto h-4 w-4 text-ink-faint" />
              </Link>
            </div>
          </section>

          {/* Counting rules */}
          <section className="card overflow-hidden" aria-label="Counting rules">
            <div className="flex items-start gap-3 border-b border-line/80 bg-surface-2/60 px-4 py-4 sm:px-5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sky-soft text-info">
                <ShieldCheck className="h-5 w-5" strokeWidth={2.2} />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">House rules</p>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.025em] text-ink">How the ledger counts</h2>
              </div>
            </div>
            <ul className="space-y-2.5 px-4 py-4 text-[12.5px] leading-relaxed text-ink-soft sm:px-5">
              <li className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf-strong" strokeWidth={2.6} />
                <span>
                  <span className="font-semibold text-ink">Revenue is active paid sales only.</span> Free plays and prize payouts never count as
                  sales or revenue.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf-strong" strokeWidth={2.6} />
                <span>
                  <span className="font-semibold text-ink">4+1 free play</span> works on single-player games starting at ₹50 or less — never on Squad.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf-strong" strokeWidth={2.6} />
                <span>
                  <span className="font-semibold text-ink">Squad bundles</span> log one separate paid sale per friend, all at the default stake.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-leaf-strong" strokeWidth={2.6} />
                <span>
                  <span className="font-semibold text-ink">Nothing is deleted.</span> Mistakes are voided with a reason and kept in the judge audit
                  trail.
                </span>
              </li>
            </ul>
            <p className="flex items-start gap-2 border-t border-line/70 bg-surface-2/50 px-4 py-3 text-[11.5px] leading-relaxed text-ink-soft sm:px-5">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-deep" />
              Editing or adding options only affects future sales — old rows keep the names, stakes and multipliers they were sold at.
            </p>
          </section>
        </div>
      </div>

      {/* ── Game editor modal ─────────────────────────────────────────────── */}
      <Modal
        open={editorOpen}
        onClose={requestCloseEditor}
        title={editing ? `Edit ${editing.name}` : "Add a game"}
        subtitle={
          editing
            ? "Changes apply to new sales only — past ledger rows keep their snapshot."
            : "Set the stake limits, payout options and behaviour for a new stall game."
        }
        size="lg"
        footer={
          <>
            <button type="button" onClick={requestCloseEditor} disabled={saving} className="btn btn-secondary !py-2.5 !text-[13px]">
              Cancel
            </button>
            <button type="submit" form="game-editor-form" disabled={saving} className="btn btn-primary !px-5 !py-2.5 !text-[13px]">
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : editing ? (
                <Save className="h-4 w-4 text-ink" />
              ) : (
                <Plus className="h-4 w-4 text-ink" />
              )}
              {saving ? "Saving…" : editing ? "Save changes" : "Add game"}
            </button>
          </>
        }
      >
        <form id="game-editor-form" onSubmit={handleEditorSubmit} noValidate className="space-y-6">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-coral/20 bg-coral-soft px-3.5 py-3 text-[12.5px] font-semibold leading-snug text-negative-deep"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}

          {/* Details */}
          <section>
            <SectionTitle title="Game details" hint="Shown at the register and judge view" />
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Game name" htmlFor="game-name" error={draftErrors.name}>
                <input
                  id="game-name"
                  className={inputClass(!!draftErrors.name)}
                  value={draft.name}
                  onChange={(event) => setTextField("name", event.target.value)}
                  maxLength={40}
                  autoComplete="off"
                  placeholder="e.g. Ring Toss"
                  aria-invalid={draftErrors.name ? true : undefined}
                />
              </FormField>
              <FormField label="Short description" htmlFor="game-description" error={draftErrors.description}>
                <input
                  id="game-description"
                  className={inputClass(!!draftErrors.description)}
                  value={draft.description}
                  onChange={(event) => setTextField("description", event.target.value)}
                  maxLength={120}
                  autoComplete="off"
                  placeholder="e.g. 3 rings · land one to win"
                  aria-invalid={draftErrors.description ? true : undefined}
                />
              </FormField>
            </div>
            <FormField
              label="Win rules & payout notes"
              htmlFor="game-rules"
              error={draftErrors.rulesText}
              hint="Optional — shown as “Win rules” in the register and payout calculator."
              className="mt-3"
            >
              <textarea
                id="game-rules"
                rows={2}
                maxLength={500}
                className={cn(inputClass(!!draftErrors.rulesText), "resize-y leading-relaxed")}
                value={draft.rulesText}
                onChange={(event) => setTextField("rulesText", event.target.value)}
                placeholder="e.g. Level 1: 20+ pts → 1.2x · Level 2: 26+ pts → 1.5x · Level 3: 32+ pts → 2x"
                aria-invalid={draftErrors.rulesText ? true : undefined}
              />
            </FormField>
          </section>

          {/* Pricing & bundle */}
          <section>
            <SectionTitle title="Pricing & bundle" hint="All amounts are whole rupees" />
            <div className="grid grid-cols-3 gap-2.5">
              <FormField label="Min ₹" htmlFor="game-min" error={draftErrors.minAmount}>
                <input
                  id="game-min"
                  className={inputClass(!!draftErrors.minAmount)}
                  inputMode="numeric"
                  value={draft.minAmount}
                  onChange={(event) => setTextField("minAmount", digitsOnly(event.target.value, 5))}
                  placeholder="50"
                  autoComplete="off"
                  aria-invalid={draftErrors.minAmount ? true : undefined}
                />
              </FormField>
              <FormField label="Max ₹" htmlFor="game-max" error={draftErrors.maxAmount}>
                <input
                  id="game-max"
                  className={inputClass(!!draftErrors.maxAmount)}
                  inputMode="numeric"
                  value={draft.maxAmount}
                  onChange={(event) => setTextField("maxAmount", digitsOnly(event.target.value, 5))}
                  placeholder="200"
                  autoComplete="off"
                  aria-invalid={draftErrors.maxAmount ? true : undefined}
                />
              </FormField>
              <FormField
                label="Default stake ₹"
                htmlFor="game-default"
                error={draftErrors.defaultAmount}
                hint={draft.isSquadBundle ? "Per friend" : undefined}
              >
                <input
                  id="game-default"
                  className={inputClass(!!draftErrors.defaultAmount)}
                  inputMode="numeric"
                  value={draft.defaultAmount}
                  onChange={(event) => setTextField("defaultAmount", digitsOnly(event.target.value, 5))}
                  placeholder="50"
                  autoComplete="off"
                  aria-invalid={draftErrors.defaultAmount ? true : undefined}
                />
              </FormField>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <Toggle
                checked={draft.isSquadBundle}
                onChange={(next) => setBoolField("isSquadBundle", next)}
                label="Squad bundle"
                description="One register tap logs several separate paid sales — one per friend."
              />
              <Toggle
                checked={draft.active}
                onChange={(next) => setBoolField("active", next)}
                label="Live at the register"
                description="Turn off to hide from new sales; past rows and totals stay intact."
              />
            </div>

            {draft.isSquadBundle ? (
              <div className="mt-3 rounded-2xl border border-warning/60 bg-warning-soft p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <FormField label="Friends in bundle" htmlFor="game-bundle-count" error={draftErrors.bundleCount} className="w-[124px]">
                    <input
                      id="game-bundle-count"
                      className={inputClass(!!draftErrors.bundleCount)}
                      inputMode="numeric"
                      value={draft.bundleCount}
                      onChange={(event) => setTextField("bundleCount", digitsOnly(event.target.value, 2))}
                      placeholder="3"
                      autoComplete="off"
                      aria-invalid={draftErrors.bundleCount ? true : undefined}
                    />
                  </FormField>
                  <p className="min-w-[180px] flex-1 pb-1 text-[12px] leading-relaxed text-ink-soft">
                    {squadPreviewValid ? (
                      <>
                        Each friend pays the default stake (<span className="font-bold text-ink">{formatINR(squadPreviewDefault!)}</span>). One tap
                        logs <span className="font-bold text-ink">{squadPreviewCount} separate paid sales</span> —{" "}
                        <span className="font-bold text-ink">{formatINR(squadPreviewDefault! * squadPreviewCount!)}</span> collected in total.
                      </>
                    ) : (
                      "Enter a valid default stake and 2–10 friends to preview the bundle maths."
                    )}
                  </p>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/80">
                  The per-friend price is the default stake. Squad bundles never appear as free-play choices.
                </p>
              </div>
            ) : null}

            <div className="mt-3 grid gap-3 sm:grid-cols-[160px_1fr] sm:items-end">
              <FormField label="Display order" htmlFor="game-sort" error={draftErrors.sortOrder} hint="Lower numbers appear first.">
                <input
                  id="game-sort"
                  className={inputClass(!!draftErrors.sortOrder)}
                  inputMode="numeric"
                  value={draft.sortOrder}
                  onChange={(event) => setTextField("sortOrder", digitsOnly(event.target.value, 4))}
                  placeholder="1"
                  autoComplete="off"
                  aria-invalid={draftErrors.sortOrder ? true : undefined}
                />
              </FormField>
              <p className="pb-1.5 text-[11.5px] leading-relaxed text-ink-soft">
                <Ticket className="mr-1 inline h-3.5 w-3.5 text-ink-deep" />
                {draftFreePlayHint}
              </p>
            </div>
          </section>

          {/* Payout options */}
          <section>
            <SectionTitle title="Payout options" hint="Optional · snapshots kept per sale" />
            {draft.variants.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-surface-2/60 px-4 py-5 text-center">
                <p className="text-[13px] font-semibold text-ink">No payout options yet</p>
                <p className="mx-auto mt-1 max-w-md text-[12px] leading-relaxed text-ink-soft">
                  Add options if the cashier should pick a payout tier (like Cards: Type / Suit, Number / Rank, Both / Exact Card) or if the payout
                  calculator needs levels to reference.
                </p>
                <button type="button" onClick={addVariant} className="btn btn-secondary mt-3 !px-3.5 !py-2 !text-[12.5px]">
                  <Plus className="h-4 w-4 text-ink" /> Add first option
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {draft.variants.map((variant, index) => {
                  const vErrors = draftErrors.variants[variant.key] ?? {};
                  const isFixed = variant.fixedAmount.trim() !== "";
                  return (
                    <div key={variant.key} className="rounded-2xl border border-line bg-surface-2/60 p-3">
                      <div className="flex items-center gap-2">
                        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink font-mono text-[11px] font-bold text-primary">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <label htmlFor={`variant-name-${variant.key}`} className="sr-only">
                            Option {index + 1} name
                          </label>
                          <input
                            id={`variant-name-${variant.key}`}
                            className={inputClass(!!vErrors.name)}
                            value={variant.name}
                            onChange={(event) => updateVariant(variant.key, { name: event.target.value })}
                            maxLength={40}
                            autoComplete="off"
                            placeholder="Option name — e.g. Both / Exact Card"
                            aria-invalid={vErrors.name ? true : undefined}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeVariant(variant.key)}
                          aria-label={`Remove option ${index + 1}`}
                          title="Remove option"
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:border-coral/40 hover:bg-coral-soft hover:text-negative-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral/30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      {vErrors.name ? <p className="mt-1 text-[11.5px] font-semibold leading-snug text-negative-deep">{vErrors.name}</p> : null}

                      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label htmlFor={`variant-fixed-${variant.key}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                            Fixed ₹ <span className="font-medium normal-case tracking-normal text-ink-faint">(optional)</span>
                          </label>
                          <input
                            id={`variant-fixed-${variant.key}`}
                            className={inputClass(!!vErrors.fixedAmount)}
                            inputMode="numeric"
                            value={variant.fixedAmount}
                            onChange={(event) => handleFixedChange(variant, event.target.value)}
                            maxLength={5}
                            autoComplete="off"
                            placeholder="Range"
                            aria-invalid={vErrors.fixedAmount ? true : undefined}
                          />
                          {vErrors.fixedAmount ? <p className="mt-1 text-[11px] font-semibold leading-snug text-negative-deep">{vErrors.fixedAmount}</p> : null}
                        </div>
                        <div>
                          <label htmlFor={`variant-min-${variant.key}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                            Min ₹
                          </label>
                          <input
                            id={`variant-min-${variant.key}`}
                            className={cn(
                              inputClass(!!vErrors.minAmount),
                              isFixed && "cursor-not-allowed border-line bg-surface-2 text-ink-faint",
                            )}
                            inputMode="numeric"
                            value={variant.minAmount}
                            disabled={isFixed}
                            onChange={(event) => updateVariant(variant.key, { minAmount: digitsOnly(event.target.value, 5) })}
                            maxLength={5}
                            autoComplete="off"
                            placeholder="50"
                            aria-invalid={vErrors.minAmount ? true : undefined}
                          />
                          {vErrors.minAmount ? <p className="mt-1 text-[11px] font-semibold leading-snug text-negative-deep">{vErrors.minAmount}</p> : null}
                        </div>
                        <div>
                          <label htmlFor={`variant-max-${variant.key}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                            Max ₹
                          </label>
                          <input
                            id={`variant-max-${variant.key}`}
                            className={cn(
                              inputClass(!!vErrors.maxAmount),
                              isFixed && "cursor-not-allowed border-line bg-surface-2 text-ink-faint",
                            )}
                            inputMode="numeric"
                            value={variant.maxAmount}
                            disabled={isFixed}
                            onChange={(event) => updateVariant(variant.key, { maxAmount: digitsOnly(event.target.value, 5) })}
                            maxLength={5}
                            autoComplete="off"
                            placeholder="200"
                            aria-invalid={vErrors.maxAmount ? true : undefined}
                          />
                          {vErrors.maxAmount ? <p className="mt-1 text-[11px] font-semibold leading-snug text-negative-deep">{vErrors.maxAmount}</p> : null}
                        </div>
                        <div>
                          <label htmlFor={`variant-mult-${variant.key}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                            Multiplier ×
                          </label>
                          <input
                            id={`variant-mult-${variant.key}`}
                            className={cn(inputClass(!!vErrors.multiplier), "font-mono")}
                            inputMode="decimal"
                            value={variant.multiplier}
                            onChange={(event) => updateVariant(variant.key, { multiplier: sanitizeDecimal(event.target.value) })}
                            maxLength={6}
                            autoComplete="off"
                            placeholder="1.5"
                            aria-invalid={vErrors.multiplier ? true : undefined}
                          />
                          {vErrors.multiplier ? <p className="mt-1 text-[11px] font-semibold leading-snug text-negative-deep">{vErrors.multiplier}</p> : null}
                        </div>
                      </div>

                      <div className="mt-2.5 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                        <div>
                          <label htmlFor={`variant-note-${variant.key}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                            Payout note <span className="font-medium normal-case tracking-normal text-ink-faint">(shown to cashier)</span>
                          </label>
                          <input
                            id={`variant-note-${variant.key}`}
                            className={inputClass(!!vErrors.payoutNote)}
                            value={variant.payoutNote}
                            onChange={(event) => updateVariant(variant.key, { payoutNote: event.target.value })}
                            maxLength={80}
                            autoComplete="off"
                            placeholder="e.g. ₹480 win · 4x payout"
                            aria-invalid={vErrors.payoutNote ? true : undefined}
                          />
                          {vErrors.payoutNote ? <p className="mt-1 text-[11px] font-semibold leading-snug text-negative-deep">{vErrors.payoutNote}</p> : null}
                        </div>
                        <label className="flex h-[40px] cursor-pointer select-none items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink transition hover:border-ink/20">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-ink"
                            checked={variant.selectable}
                            onChange={(event) => updateVariant(variant.key, { selectable: event.target.checked })}
                          />
                          POS choice
                        </label>
                      </div>
                      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
                        {variant.selectable
                          ? "Shown as a selectable chip in the register — the cashier picks it for each sale."
                          : "Hidden from register chips; kept as a reference for payout suggestions."}
                        {isFixed ? " Fixed stake overrides min/max." : ""}
                      </p>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={addVariant}
                  className="btn btn-secondary w-full !border-dashed !py-2.5 !text-[12.5px]"
                >
                  <Plus className="h-4 w-4 text-ink" /> Add payout option
                </button>
              </div>
            )}
          </section>

          {errorCount > 0 ? (
            <p className="text-center text-[11.5px] font-semibold text-negative-deep">
              {errorCount} {errorCount === 1 ? "field needs" : "fields need"} attention — see highlights above.
            </p>
          ) : null}
        </form>
      </Modal>

      {/* ── Discard confirmation ──────────────────────────────────────────── */}
      <Modal
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title="Discard unsaved changes?"
        subtitle={editing ? `Your edits to “${editing.name}” haven’t been saved.` : "This new game hasn’t been saved yet."}
        size="sm"
        tone="danger"
        footer={
          <>
            <button type="button" onClick={() => setDiscardOpen(false)} className="btn btn-secondary !py-2.5 !text-[13px]">
              Keep editing
            </button>
            <button type="button" onClick={closeEditor} className="btn btn-danger !py-2.5 !text-[13px]">
              Discard changes
            </button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-ink-soft">
          Nothing will be saved to the stall menu. Existing sales and payouts are never affected either way.
        </p>
      </Modal>
    </div>
  );
}
