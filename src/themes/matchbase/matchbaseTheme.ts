import { defineTheme } from "@astryxdesign/core/theme";

/**
 * Matchbase's Precision Blue look for Astryx components.
 *
 * Every colour points at the app's own design tokens in globals.css instead of
 * repeating hex values. Those tokens already switch with the app's dark mode
 * (the `.dark` class), so Astryx components follow the same palette, the same
 * dark mode and any future rebrand without a second copy of the colours. The fallbacks are the light-mode
 * values, used only if a token is ever missing.
 *
 * Rebuild after editing: npx @astryxdesign/cli@0.7.29 theme build src/themes/matchbase/matchbaseTheme.ts
 */
export const matchbaseTheme = defineTheme({
  name: "matchbase",
  tokens: {
    "--color-accent": "var(--primary, #3563e9)",
    "--color-on-accent": "var(--primary-foreground, #ffffff)",
    "--color-accent-muted": "var(--primary-soft, #ebf1fd)",
    "--color-text-accent": "var(--primary, #3563e9)",

    "--color-background-body": "var(--background, #f5f7fb)",
    "--color-background-surface": "var(--surface, #ffffff)",
    "--color-background-card": "var(--surface, #ffffff)",
    "--color-background-popover": "var(--surface, #ffffff)",
    "--color-background-muted": "var(--surface-subtle, #f8fafc)",

    "--color-text-primary": "var(--foreground, #14213d)",
    "--color-text-secondary": "var(--muted-foreground, #5f6e84)",
    "--color-icon-primary": "var(--foreground, #14213d)",
    "--color-icon-secondary": "var(--muted-foreground, #5f6e84)",

    "--color-border": "var(--border, #e2e8f0)",
    "--color-border-emphasized": "var(--border-strong, #cbd5e1)",
    "--color-border-control": "var(--border-strong, #cbd5e1)",

    "--color-success": "var(--positive-fg, #087b70)",
    "--color-success-muted": "var(--positive-bg, #e1f5f1)",
    "--color-text-success": "var(--positive-fg, #087b70)",
    "--color-warning": "var(--warning-fg, #b45309)",
    "--color-warning-muted": "var(--warning-bg, #fff4d6)",
    "--color-text-warning": "var(--warning-fg, #b45309)",
    "--color-error": "var(--danger-fg, #c04040)",
    "--color-error-muted": "var(--danger-bg, #fdebec)",
    "--color-text-error": "var(--danger-fg, #c04040)",

    "--focus-outline-color": "var(--ring, #3563e9)",
    "--font-family-body": "var(--font-geist-sans, ui-sans-serif), ui-sans-serif, system-ui, sans-serif",
    "--font-family-heading": "var(--font-geist-sans, ui-sans-serif), ui-sans-serif, system-ui, sans-serif",
    "--font-family-code": "var(--font-geist-mono, ui-monospace), ui-monospace, monospace",

    "--radius-element": "8px",
    "--radius-container": "var(--radius, 10px)",
  },
});
