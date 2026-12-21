---
version: alpha
name: StallSync · Wise-Inspired Design System
description: A mobile-first fintech design system for StallSync, adapted from Wise's design language (analysis from VoltAgent/awesome-design-md). A single lime-green action colour and near-black ink sit on a sage-tinted canvas; white 24px-rounded cards carry dense money data; heavy 800–900 display type gives headings confidence while Inter keeps the register legible in a crowded carnival.
colors:
  primary: "#9fe870"
  primary-active: "#cdffad"
  primary-neutral: "#c5edab"
  primary-pale: "#e2f6d5"
  ink: "#0e0f0c"
  ink-deep: "#163300"
  body: "#454745"
  mute: "#6f716d"
  canvas: "#ffffff"
  canvas-soft: "#e8ebe6"
  canvas-soft-deep: "#dde2da"
  hairline: "#d6dbd2"
  positive: "#2ead4b"
  positive-deep: "#054d28"
  warning: "#ffd11a"
  warning-deep: "#b86700"
  warning-soft: "#fff0dc"
  negative: "#d03238"
  negative-deep: "#a72027"
  negative-soft: "#fbe9e9"
  negative-bg: "#320707"
  info: "#146c8a"
  info-soft: "#dff5fb"
  accent-orange: "#ffc091"
  accent-cyan: "#38c8ff"
typography:
  display-hero:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 48px
    fontWeight: 900
    lineHeight: 1.02
    letterSpacing: -0.04em
  display-lg:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 40px
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: -0.035em
  display-md:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 32px
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: -0.03em
  heading-lg:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 24px
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: -0.025em
  heading-md:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 20px
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: -0.02em
  title:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 16px
    fontWeight: 700
    lineHeight: 1.3
  body-md:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.45
  body-sm-strong:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.45
  button:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.4
  eyebrow:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 11px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: 0.16em
    textTransform: uppercase
  money:
    fontFamily: Inter, system-ui, sans-serif
    fontSize: 30px
    fontWeight: 800
    lineHeight: 1
    letterSpacing: -0.03em
    fontFeature: "tnum, calt"
  mono:
    fontFamily: "JetBrains Mono", ui-monospace, monospace
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.5
rounded:
  none: 0px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  pill: 9999px
  full: 9999px
spacing:
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
components:
  nav-bar:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm-strong}"
    borderColor: "{colors.hairline}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.xl}"
    padding: "12px 24px"
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
  button-secondary:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    borderColor: "rgba(14, 15, 12, 0.15)"
    rounded: "{rounded.xl}"
  button-danger:
    backgroundColor: "{colors.negative}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.xl}"
  text-input:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    borderColor: "rgba(14, 15, 12, 0.25)"
    typography: "{typography.body-md}"
    rounded: "{rounded.md}"
    padding: "10px 14px"
  card:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "{spacing.xl}"
    borderColor: "{colors.hairline}"
  card-dark:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.primary}"
    rounded: "{rounded.xl}"
    padding: "{spacing.xl}"
  card-feature-green:
    backgroundColor: "{colors.primary-pale}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "{spacing.xl}"
  badge-positive:
    backgroundColor: "{colors.primary-pale}"
    textColor: "{colors.positive-deep}"
    typography: "{typography.body-sm-strong}"
    rounded: "{rounded.pill}"
  badge-negative:
    backgroundColor: "{colors.negative-soft}"
    textColor: "{colors.negative-deep}"
    typography: "{typography.body-sm-strong}"
    rounded: "{rounded.pill}"
  badge-warning:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning-deep}"
    typography: "{typography.body-sm-strong}"
    rounded: "{rounded.pill}"
  badge-info:
    backgroundColor: "{colors.info-soft}"
    textColor: "{colors.info}"
    typography: "{typography.body-sm-strong}"
    rounded: "{rounded.pill}"
---

# StallSync Design System — Wise-Inspired Fintech

> Source: adapted from the Wise analysis in [`VoltAgent/awesome-design-md`](https://github.com/VoltAgent/awesome-design-md) (`design-md/wise/DESIGN.md`), then tuned for StallSync's dual job: **a cashier's register in bright daylight and an auditor's evidence pack.**

## 1. Why Wise for StallSync

StallSync is a mobile-first carnival POS handling real money — cash, auto-detected UPI credits, manual UPI, bundles, payouts and a judge's scorecard. The design has to do two opposite things at once: feel energetic enough for a winter carnival and calm enough to trust with a cash box.

Wise's system solves that tension. A single vivid green action colour gives every "record this" moment a clear target. A sage-tinted canvas and white rounded cards keep long ledgers and audit tables airy. Heavy near-black display type gives headings a confident, editorial voice, while Inter stays neutral for dense, tabular money data. Compared with other candidates in the collection:

- **NerdWallet** (deep green + dense comparison tables) is trustworthy but square, flat and clinical — less friendly for a phone register.
- **Mastercard** (warm cream + pill/orbit shapes) is editorial and premium, but its orbit motifs don't map to dense POS controls.
- **Stripe / Mercury** are cool, navy/indigo fintech systems that lose the carnival's warmth.
- **Square** is a strong commerce system, but its blue + serif identity reads as a different brand.
- **Airbnb / Starbucks** are warm and rounded, but not built for audit-grade numeric density.

Wise is the best fit: **friendly fintech** with the geometry and data clarity StallSync needs. We keep our own panda mark, "Panda Games" voice and money semantics — this is an adaptation, not a clone.

## 2. Visual Theme & Atmosphere

A calm Scandinavian fintech magazine that happens to be selling carnival games. The page canvas is a muted sage-tinted grey (`#e8ebe6`), never sterile white. Work happens inside pure white cards with 24px radii. The single saturated action colour is **Wise Green** (`#9fe870`) with **near-black text on top** — high contrast, impossible to miss on a phone in sunlight, and never used for success states.

Dark moments — the sign-in panel, the official scorecard hero and the Total Revenue KPI — use **ink** (`#0e0f0c`) with lime text or icons. Dark cards are rare and deliberate; they mark the most important numbers and brand moments. Everything else alternates white cards on sage.

Depth comes from surface contrast, not from drop shadows. Cards carry only a hairline border and an almost invisible settle shadow. Buttons and cards share the same generous 24px radius; inputs step down to 12px so forms feel precise.

## 3. Color Palette & Roles

### Brand & Action

| Token | Hex | Role |
|---|---|---|
| `primary` | `#9fe870` | **The** primary action. Every `.btn-primary`, selected register chip, active filter and focus halo. |
| `primary-active` | `#cdffad` | Hover/active tint of the primary green. |
| `primary-neutral` | `#c5edab` | Mid-green fill for avatars, quiet highlights. |
| `primary-pale` | `#e2f6d5` | Soft green wash: positive badges, feature cards, rule callouts, online banner. |

### Ink & Text

| Token | Hex | Role |
|---|---|---|
| `ink` | `#0e0f0c` | Headings, primary text, dark surfaces, text on lime. |
| `ink-deep` | `#163300` | Deep olive green for text/icons on pale green washes (`forest` alias). |
| `body` / `ink-soft` | `#454745` | Secondary copy, labels, helper text. |
| `mute` / `ink-faint` | `#6f716d` | Metadata, timestamps, tertiary icons. Still readable on white. |

### Surfaces & Lines

| Token | Hex | Role |
|---|---|---|
| `canvas` / `surface` | `#ffffff` | Cards, modals, nav bars, inputs. |
| `canvas-soft` / `paper` | `#e8ebe6` | The page background. |
| `canvas-soft-deep` / `paper-deep` | `#dde2da` | Pressed/active neutral fills, progress tracks. |
| `surface-2` | `#f1f4ee` | Quiet row hover, card footer, secondary button hover. |
| `hairline` / `line` | `#d6dbd2` | Card borders, dividers, inactive controls. |

### Semantic Money States

| Token | Hex | Use for |
|---|---|---|
| `positive` / `positive-deep` | `#2ead4b` / `#054d28` | Success, online, net-profit badges. **Never** the Wise Green CTA. |
| `warning` / `warning-deep` / `warning-soft` | `#ffd11a` / `#b86700` / `#fff0dc` | Offline banner, free-play/loyalty, pending sync, payout accents. |
| `negative` / `negative-deep` / `negative-soft` | `#d03238` / `#a72027` / `#fbe9e9` | Voids, destructive actions, form errors, net loss. |
| `info` / `info-soft` | `#146c8a` / `#dff5fb` | UPI Manual, links, informational callouts. |
| `accent-orange` / `accent-cyan` | `#ffc091` / `#38c8ff` | Illustration only; never text or CTA. |

**Payment-mode colours** (consistent across register, ledger, logs and scorecard):

- **Cash** → primary lime + ink (`bg-primary text-ink`) or `warning-soft` + `warning-deep` for chips.
- **UPI Auto** → `primary-pale` + `positive-deep` (the money arrived by itself).
- **UPI Manual** → `info-soft` + `info`.
- **Free play** → `warning-soft` + `warning-deep` (loyalty, ₹0 revenue).
- **Payout** → `surface-2` + `ink` with a minus sign; never red unless it is an error. Red is reserved for voiding.

## 4. Typography

**One family, a wide weight ladder.** Inter replaces Wise Sans (per the collection's own substitution note: Inter 900 for display; Inter for everything else). JetBrains Mono is reserved for UTRs, request IDs, webhook hashes and raw payloads.

| Role | Size | Weight | Tracking | Notes |
|---|---|---|---|---|
| Sign-in hero | 34–54px | 900 | -0.04em | `.font-display` + `font-black`; lime highlight word on ink. |
| Page title (`h1`) | 24–32px | 800 | -0.03em | "Register & ledger", "Judge summary", etc. |
| Section title (`h2`) | 20px | 800 | -0.02em | Card headers. |
| Card / row title | 15–16px | 700 | -0.01em | Game name, list item title. |
| Money figure | 26–34px | 800 | -0.03em | Always `tabular-nums`. |
| Body | 14–16px | 400 | -0.006em | `ink-soft` for secondary. |
| Label / eyebrow | 11–12px | 700 | 0.12–0.18em | Uppercase, short. |
| Mono | 10.5–12px | 500 | 0 | UTR, IDs, JSON. |

**Rules**

- Headings are never lighter than 700; page/hero headings are 800–900.
- Money figures always use tabular numerals and carry the `₹` symbol via `formatINR`.
- Body copy stays at 400 (not 300 as in Wise's marketing site) because the register is read on phones in bright carnival lighting.
- Uppercase is reserved for labels, eyebrows and badges — never paragraphs.

## 5. Shapes, Spacing & Elevation

- **Radius:** cards, modals, primary/secondary buttons = `24px` (`rounded-3xl`); nested option tiles and inputs = `12–16px` (`rounded-xl`/`rounded-2xl`); chips, filters, badges = pill. Compact icon buttons may use 12–16px; text buttons stay pill-shaped (a compact pill is still a 24px-radius shape).
- **Spacing:** 4px base. Page gutters 16px mobile / 24–32px desktop. Card padding 16–24px. Section gap 16–20px. Touch targets ≥ 44px on mobile.
- **Elevation:** Level 0 flat on canvas; Level 1 hairline border; Level 2 white card + soft `shadow-card`; Level 3 overlay/modals + `shadow-lift`; dark feature cards use `shadow-ink`. Never stack heavy shadows on in-page cards.
- **Decorative depth:** the optional `.ticket-edge` lime dot field is allowed only on ink surfaces; `.carnival-stripes` only on the printed judge header. No colored blob gradients.

## 6. Components

### App shell

- **Desktop sidebar:** white surface (`bg-surface`) with a right hairline, not a dark gradient. Brand lockup uses the panda mark in an ink tile. Stall card sits on `surface-2`. Active nav item is a pill with `bg-primary text-ink` and an ink icon tile; inactive items are `text-ink-soft` with hover `bg-surface-2`. Live-status card uses positive/pale green; user card sits on `surface-2`.
- **Mobile top bar:** sticky translucent sage/white bar, panda in an ink tile, live dot. **Bottom nav:** white bar with hairline top; active item is a `bg-primary text-ink` pill icon with ink label.

### Cards

- `.card` = white, `rounded-3xl`, hairline border, soft shadow. Header strips inside cards use `bg-surface-2/60` or plain white with a divider.
- **Dark feature card** (Total Revenue KPI, Judge hero, login panel): `bg-ink text-white` with `text-primary` for hero figures/highlights.
- **Tinted callout:** `bg-primary-pale text-ink-deep` for positive/informational callouts (calculator, sync success, magic link ready). `bg-warning-soft` for free-play/offline. `bg-negative-soft text-negative-deep` for errors/void warnings.

### Buttons

- **Primary** (`.btn-primary`): lime fill, ink text, 24px radius, 48px tall. One per view/section. Icons inherit ink (`text-ink`), never lime on lime.
- **Secondary** (`.btn-secondary`): white fill, hairline ink border, ink text. Use for Cancel, Export, Refresh, Copy.
- **Ghost**: text-only quiet action.
- **Danger** (`.btn-danger`): red fill, white text — only for destructive confirmation (Void, Discard).
- **Compact buttons:** may reduce padding but keep pill geometry; remove `!rounded-xl` overrides in favour of `!rounded-full`.

### Inputs

White background, 1px ink-at-25% border, 12px radius, focus border ink + 4px lime halo. Labels use `.field-label` above the field. Helper text below in `text-ink-soft` 11.5–12px. Error alerts use `negative-soft` background with `negative-deep` text and an icon.

### Selection controls (POS)

- **Game cards:** inactive = white + hairline; active = `bg-primary text-ink` with ink border/check, or `bg-primary-pale` with ink check. Avoid dark-green fills here — lime marks the selection.
- **Variant / amount chips:** active = lime fill + ink text; custom amount input matches the pill geometry. Mode toggle active = ink fill with lime text (`bg-ink text-primary`) so payment mode reads as a distinct, weighty choice.
- **Ledger filters:** active = ink pill with lime text (or lime pill with ink text); inactive = white hairline pill.
- **Status badges:** pills in semantic tints only.

### Money & audit views

- Money is the loudest element in each row: tabular, weight 700–800. Supporting info (payer, time, ID, UTR) sits underneath in 11.5–12px.
- Voided rows stay visible when "Show voided" is on: muted text, line-through, negative-soft badge, never removed.
- Tables use hairline horizontal rules only, with white and `surface-2` alternating bands. Totals row uses ink text and a heavier top border.

### Modals & toasts

- Modals: white `rounded-3xl` panels with `shadow-lift`, ink overlay at 50–60%, lime primary submit and white secondary cancel. Destructive titles use `negative`.
- Toasts: ink surface with lime icon for success, negative surface for errors, amber-tinted ink for warnings.

## 7. Layout Principles

- **Mobile-first POS:** on phones the register flows vertically: page header → offline banner → KPI stack (hero card full-width, then 2×2) → Quick Entry → Squad shortcut → Ledger. Bottom nav stays fixed with safe-area padding; main content reserves `pb-32`.
- **Desktop POS:** 12-column grid: Quick Entry + Squad shortcut in the left 5 columns, sticky-feeling ledger in the right 7; KPI strip spans all 4 tiles.
- **Audit/Judge:** single readable document that prints cleanly. Dark hero summary with three key figures, then white cards for payment mix, per-game table, voided audit trail and event log.
- **Webhook setup:** two-column on desktop (credentials + payload contract), live simulator and results full-width.
- **Maximum content width:** 1420px inside the shell; forms and modals keep 1–2 column field grids.
- **No horizontal overflow on mobile:** filter strips scroll inside `.scroll-slim`; tables reflow inside their cards.

## 8. Responsive Behavior

| Width | Changes |
|---|---|
| < 640px | Single column. Mobile top bar + bottom nav. KPI hero full-width, others 2-up. Modals become bottom sheets. Tables scroll horizontally inside cards. |
| 640–1023px | Two-up cards/tiles where useful; modals centred. |
| 1024–1279px | Desktop sidebar (268px) replaces mobile nav. POS stays stacked until `xl`. |
| ≥ 1280px | POS splits 5/7 columns; KPI strip becomes 4-up. |

Touch targets ≥ 44px. Every icon-only button carries an `aria-label`. Focus-visible rings use ink/lime halo, never removed.

## 9. Do's and Don'ts

### Do

- Reserve `primary` lime for **actions and active states**. Every primary button is lime with ink text.
- Sit white cards on the sage canvas and let surface contrast carry elevation.
- Use 24px radius for cards and buttons; use pills for chips, filters and compact buttons.
- Keep money figures heavy and tabular; keep supporting text quiet.
- Use the semantic ladder for status: positive for success/profit, warning for offline/loyalty, negative for void/errors, info for UPI Manual.
- Use ink surfaces with lime highlights for hero moments (Total Revenue, Judge scorecard, login panel).
- Make every state reachable by keyboard and labelled for screen readers.

### Don't

- Don't use lime as a success indicator or as text on white — lime is a fill, not an ink.
- Don't put lime text or icons on a lime button; icons inside `.btn-primary` are ink.
- Don't introduce purple, berry or forest green as a second brand accent. Free plays use the warning/amber family; UPI Manual uses info/cyan.
- Don't use negative red for ordinary payouts — only for destructive actions, voids and errors.
- Don't render primary CTAs as sharp rectangles or small 12px-radius buttons; remove old rounded overrides.
- Don't add decorative colour blobs, multi-colour page gradients or heavy drop shadows to cards.
- Don't hide or delete ledger rows — voided rows are muted, line-through and kept for audit.
- Don't exceed three competing visual weights in one card.

## 10. Agent Prompt Guide

When building or editing any StallSync screen:

1. Start on `bg-paper` (sage `#e8ebe6`). Put content in `.card` (white, `rounded-3xl`, hairline, soft shadow).
2. Primary action → `.btn-primary` (lime `#9fe870`, ink text). Secondary → `.btn-secondary`. Destructive → `.btn-danger`.
3. Use `text-ink` for headings/amounts, `text-ink-soft` for supporting copy, `text-ink-faint` for metadata. Never put `text-mango`/lime text on white.
4. Selected/active state → lime fill with ink text (or ink fill with lime text for toggles and dark pills).
5. Status colours → `bg-leaf text-forest` (positive/UPI Auto), `bg-sky-soft text-sky` (UPI Manual), `bg-berry-soft text-berry` (free play/warning), `bg-coral-soft text-coral` (void/error), `bg-surface-2 text-ink` (payout).
6. Headings: `font-display font-black tracking-tight` for page/hero; `font-display font-bold` for section/card titles.
7. Money: `font-display font-bold tabular-nums` with `formatINR()`.
8. Round buttons and cards at 24px (`rounded-3xl`, `!rounded-full` for compact). Inputs stay 12px (`rounded-xl`).
9. In dark ink surfaces use `text-primary` for highlights and `bg-white/10` for icon tiles — no forest gradients.
10. Keep touch targets ≥ 44px and `aria-label`s on icon-only controls.

**Core tokens at a glance:** `primary #9fe870` · `ink #0e0f0c` · `ink-deep #163300` · `canvas-soft #e8ebe6` · `canvas #ffffff` · `positive #2ead4b` · `warning-deep #b86700` · `negative #d03238` · `info #146c8a`.
