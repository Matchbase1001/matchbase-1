"use client";

import { useSyncExternalStore } from "react";
import { Theme } from "@astryxdesign/core/theme";
import { matchbaseTheme } from "@/themes/matchbase/matchbase";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

const isDark = () => document.documentElement.classList.contains("dark");

/**
 * Wraps Astryx components in the Matchbase theme and keeps them in the same
 * light or dark mode as the rest of the app (the `.dark` class on <html>).
 */
export function MatchbaseAstryxTheme({ children }: { children: React.ReactNode }) {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return (
    <Theme theme={matchbaseTheme} mode={dark ? "dark" : "light"}>
      {children}
    </Theme>
  );
}
