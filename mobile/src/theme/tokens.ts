import type { Tone } from "@contracts";

/**
 * Precision Blue tokens, mirrored from src/app/globals.css and docs/DESIGN_SYSTEM.md.
 * Electric Blue = things the user does. Teal = intelligence (matching, compatibility).
 * Teal text uses `intelligenceText` because #0D9488 is graphics-only contrast on white.
 */
export interface Palette {
  background: string;
  surface: string;
  surfaceSubtle: string;
  foreground: string;
  muted: string;
  border: string;
  borderStrong: string;
  navy: string;
  primary: string;
  primaryPressed: string;
  primaryForeground: string;
  primarySoft: string;
  intelligence: string;
  intelligenceText: string;
  intelligenceSoft: string;
  positiveBg: string;
  positiveFg: string;
  warningBg: string;
  warningFg: string;
  dangerBg: string;
  dangerFg: string;
  neutralBg: string;
  neutralFg: string;
  wordmarkLead: string;
  wordmarkAccent: string;
  overlay: string;
  /** Deep brand panel behind hero cards (white text on it). */
  hero: string;
  heroSoft: string;
  heroMuted: string;
  /** Logo mint, for graphics and text on the hero panel. */
  mint: string;
  /** Card shadow colour; cards use a border instead when this is transparent. */
  shadow: string;
}

export const light: Palette = {
  background: "#F4F6FB",
  surface: "#FFFFFF",
  surfaceSubtle: "#F8FAFC",
  foreground: "#14213D",
  muted: "#5F6E84",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  navy: "#14213D",
  primary: "#0A6BF0",
  primaryPressed: "#0756C4",
  primaryForeground: "#FFFFFF",
  primarySoft: "#EAF2FE",
  intelligence: "#0D9488",
  intelligenceText: "#087B70",
  intelligenceSoft: "#E1F5F1",
  positiveBg: "#E1F5F1",
  positiveFg: "#087B70",
  warningBg: "#FFF4D6",
  warningFg: "#B45309",
  dangerBg: "#FDEBEC",
  dangerFg: "#C04040",
  neutralBg: "#EEF2F6",
  neutralFg: "#475569",
  wordmarkLead: "#14213D",
  wordmarkAccent: "#0B57DE",
  overlay: "rgba(20, 33, 61, 0.35)",
  hero: "#073475",
  heroSoft: "rgba(255, 255, 255, 0.16)",
  heroMuted: "#BFD3F7",
  mint: "#25CEAF",
  shadow: "#14213D",
};

export const dark: Palette = {
  background: "#0B1220",
  surface: "#111A2E",
  surfaceSubtle: "#0F1729",
  foreground: "#E6EBF5",
  muted: "#9AA8C4",
  border: "#23304A",
  borderStrong: "#334466",
  navy: "#E6EBF5",
  primary: "#5B82F0",
  primaryPressed: "#7695F3",
  primaryForeground: "#0B1220",
  primarySoft: "#18264A",
  intelligence: "#14B8A6",
  intelligenceText: "#5EEAD4",
  intelligenceSoft: "#0E2E2A",
  positiveBg: "#0E2E2A",
  positiveFg: "#5EEAD4",
  warningBg: "#33270D",
  warningFg: "#FBBF24",
  dangerBg: "#3A1518",
  dangerFg: "#F87171",
  neutralBg: "#1A2540",
  neutralFg: "#CBD5E1",
  wordmarkLead: "#FFFFFF",
  wordmarkAccent: "#5B8DF5",
  overlay: "rgba(0, 0, 0, 0.5)",
  hero: "#0E2C63",
  heroSoft: "rgba(255, 255, 255, 0.14)",
  heroMuted: "#B4C8EE",
  mint: "#25CEAF",
  shadow: "transparent",
};

/** Logo colours are fixed brand values, identical in both schemes. */
export const LOGO = { blue: "#0A6BF0", teal: "#25CEAF", overlap: "#073475" } as const;

export function toneColors(p: Palette, tone: Tone): { bg: string; fg: string } {
  switch (tone) {
    case "positive":
      return { bg: p.positiveBg, fg: p.positiveFg };
    case "warning":
      return { bg: p.warningBg, fg: p.warningFg };
    case "danger":
      return { bg: p.dangerBg, fg: p.dangerFg };
    case "primary":
      return { bg: p.primarySoft, fg: p.primary };
    case "intelligence":
      return { bg: p.intelligenceSoft, fg: p.intelligenceText };
    default:
      return { bg: p.neutralBg, fg: p.neutralFg };
  }
}

/** iOS text styles (points at the default Dynamic Type size; Text scales with the user's setting). */
export const type = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: "800", letterSpacing: -0.6 },
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700" },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: "700" },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: "600" },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  body: { fontSize: 17, lineHeight: 22, fontWeight: "400" },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: "400" },
  subhead: { fontSize: 15, lineHeight: 20, fontWeight: "400" },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: "400" },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: "500" },
} as const;

export type TextVariant = keyof typeof type;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;
export const radius = { sm: 10, md: 16, lg: 22, xl: 28, pill: 999 } as const;

/** Soft card lift in light mode; dark mode uses a hairline border instead. */
export function elevation(p: Palette, level: 1 | 2 = 1) {
  if (p.shadow === "transparent") return { borderWidth: 1, borderColor: p.border };
  return level === 1
    ? { shadowColor: p.shadow, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 2 }
    : { shadowColor: p.shadow, shadowOpacity: 0.14, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8 };
}
