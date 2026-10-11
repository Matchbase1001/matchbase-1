# Design system — Precision Blue

Tokens live in `src/app/globals.css` as CSS variables and are exposed to Tailwind through `@theme inline`. Components use semantic utilities (`bg-surface`, `text-muted-foreground`, `bg-positive-bg text-positive-fg`), never raw hex, so the dark theme and rebrands are token changes.

## Palette

| Role                                           | Token                                         | Light                 | Notes                                                           |
| ---------------------------------------------- | --------------------------------------------- | --------------------- | --------------------------------------------------------------- |
| Navy (brand, sidebar, headings)                | `--navy`, `--foreground`, `--sidebar`         | `#14213D`             |                                                                 |
| Electric Blue (primary actions, links, focus)  | `--primary`, `--ring`                         | `#3563E9`             | 5.1:1 on white                                                  |
| Teal (intelligence, compatibility, automation) | `--intelligence`                              | `#0D9488`             | 3.7:1 on white — graphics only (bars, swatches, icons ≥ 3:1)    |
| Teal text / solid fills                        | `--intelligence-text`, `--intelligence-solid` | `#087B70`             | Used for teal text and behind white text                        |
| Cloud Grey (page background)                   | `--background`                                | `#F5F7FB`             |                                                                 |
| White (surfaces)                               | `--surface`                                   | `#FFFFFF`             |                                                                 |
| Supporting text                                | `--muted-foreground`                          | `#5F6E84`             | Brief specifies `#64748B`; see deviations                       |
| Borders                                        | `--border` / `--border-strong`                | `#E2E8F0` / `#CBD5E1` | Decorative separation; see the open item on input borders below |

Status pairs (background / foreground):

| Status   | Tokens                            | Light                                    |
| -------- | --------------------------------- | ---------------------------------------- |
| Positive | `--positive-bg` / `--positive-fg` | `#E1F5F1` / `#087B70`                    |
| Warning  | `--warning-bg` / `--warning-fg`   | `#FFF4D6` / `#B45309`                    |
| Error    | `--danger-bg` / `--danger-fg`     | `#FDEBEC` / `#C04040` (brief: `#C24141`) |
| Neutral  | `--neutral-bg` / `--neutral-fg`   | `#EEF2F6` / `#475569`                    |

Charts: `--chart-1..5` (blue, teal, navy, slate, amber).

### Deviations from the brief (for WCAG 2.2 AA)

Measured contrast for normal-size text must be at least 4.5:1. Three pairs from the brief measured just under:

| Pair                           | Brief                  | Ratio | Adjusted       | Ratio                            |
| ------------------------------ | ---------------------- | ----- | -------------- | -------------------------------- |
| Supporting text on Cloud Grey  | `#64748B` on `#F5F7FB` | 4.44  | `#5F6E84`      | 4.83 (≥ 4.5 on every light tint) |
| Error text on error background | `#C24141` on `#FDEBEC` | 4.43  | `#C04040`      | 4.51                             |
| White on Teal (buttons)        | `#FFFFFF` on `#0D9488` | 3.74  | fill `#087B70` | 5.15                             |

`--primary-soft` (not in the brief) is `#EBF1FD` so primary text on it reaches 4.51:1. The adjustments are visually indistinguishable; every fill, border and graphic still uses the exact brief values.

### Dark theme

`.dark` on `<html>` swaps every token (navy-black background `#0B1220`, surfaces `#111A2E`, lighter blue `#5B82F0`, teal `#14B8A6`). All text pairs were checked at ≥ 4.5:1. Light is the default; a theme toggle sits in the top bar of the marketing site, employer app and candidate app.

## Logo

`src/components/brand/logo.tsx` renders the Matchbase mark as inline SVG: two figures forming an "M", with heads above each peak. Logo colours are fixed brand-asset values, separate from the UI tokens:

| Part                       | Colour                                 |
| -------------------------- | -------------------------------------- |
| Left figure                | `#0A6BF0`                              |
| Right figure               | `#25CEAF`                              |
| Overlap where figures meet | `#073475`                              |
| Wordmark "match"           | `--navy` (white on dark surfaces)      |
| Wordmark "base"            | `#0B57DE` (`#5B8DF5` on dark surfaces) |

The wordmark is lowercase, bold Inter. `src/app/icon.svg` and `src/app/apple-icon.png` are the browser and home-screen icons.

## Typography

Geist Sans for UI, Geist Mono for codes and identifiers (loaded via the `geist` package, no external font requests). The brief allows Inter or Geist; Geist was chosen for its tabular figures and compact width in dense tables.

| Use                     | Class                                   |
| ----------------------- | --------------------------------------- |
| Page title              | `text-2xl font-semibold tracking-tight` |
| Section / card title    | `text-base font-semibold`               |
| Body                    | `text-sm`                               |
| Dense table / secondary | `text-[13px]`                           |
| Meta, badges            | `text-xs`                               |

Numbers in tables and KPIs use `tabular-nums`.

## Spacing, radius, elevation

4 px grid via Tailwind spacing. Radius `--radius: 10px` (cards `rounded-xl`, controls `rounded-md`). Elevation is minimal: `shadow-xs` on buttons and cards, borders do most of the separation.

## Components (`src/components/ui`)

- **Button** — variants `primary`, `secondary`, `ghost`, `intelligence` (teal, for matching/automation actions), `danger`, `link`, `navy`; sizes `xs`, `sm`, `md`, `lg`, `icon`, `icon-sm`. Supports `asChild`.
- **Badge** — tones `neutral`, `positive`, `warning`, `danger`, `primary`, `intelligence`, `outline`, `navy`.
- **Card** family, **Table** family (`Table`, `THead`, `TBody`, `TR`, `TH`, `TD`), **Field** with label/hint/error wiring, `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `Slider`, `Tabs`, `Tooltip`, `Progress`, `Skeleton`.
- **Overlays** — `DialogContent`, `SheetContent`, `ConfirmDialog` (destructive confirmations), dropdown menu, popover.
- **Page furniture** — `PageHeader`, `SectionHeading`, `EmptyState`, `NoAccess`, `UpgradePrompt` (plan gating), `DemoNotice` (labels simulated/demo activity), `Avatar`, `Kbd`, `CopyButton`, `UrlSelect` (filters stored in the URL).

Matching-specific components (`src/components/matching`): `EssentialBadge`, `CriterionIcon`, `EvidenceBadge` (shows provenance — self-reported, clarification, resume-extracted…), `ScoreMeter`, `StageBadge`, `AvailabilityView`.

## Semantic conventions

- **Teal means "the system computed this"** — match scores, clarification autopilot, simulator, workforce puzzle. Blue means "you can act on this".
- **Unknown is not red.** `unknown` / `insufficient_info` use the warning tone with a dashed-circle icon, never the error tone.
- **Simulated activity is always labelled** with `DemoNotice` or an outline badge (e.g. "Simulated", "Calendar not connected").
- Status is never conveyed by colour alone: every status badge has text and/or an icon.

## Accessibility

- Skip-to-content link; landmarks (`nav`, `main`, `aside`); one `h1` per page.
- Visible focus: 2 px `outline-ring` with offset on all interactive elements.
- Form errors are linked via `aria-describedby` and announced with `role="alert"`; required fields are marked visually and for screen readers.
- Custom controls use the correct roles (radiogroups for availability status, `aria-checked`, `aria-pressed`).
- Charts are `role="img"` with a text summary in `aria-label`, and chart animation is disabled.
- `prefers-reduced-motion` disables transitions and animations.
- Controls are 28–36 px high, above the WCAG 2.2 minimum target size of 24 × 24 px.

Open items:

- **Input borders.** Text inputs use `#E2E8F0` on white (1.2:1). WCAG 1.4.11 asks for 3:1 where the border is what identifies the control. Inputs here are always labelled and have a shadow, but a stricter reading needs a darker border (≈ `#8A99AD`), which is a visible design change. Decision (2026-10-11): keep `#E2E8F0` for now; revisit during the accessibility audit.
- A manual audit with screen readers and keyboard-only navigation has not been done yet; see `docs/IMPLEMENTATION_PLAN.md`.
