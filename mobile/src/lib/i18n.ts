import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { KO } from "./i18n-ko";

/** App languages. English text is the key; anything without a translation falls back to English. */
export type Lang = "en" | "ko";
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "ko", label: "한국어" },
];

const STORE_KEY = "matchbase.lang";
function deviceDefault(): Lang {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ko") ? "ko" : "en";
  } catch {
    return "en";
  }
}

let current: Lang = deviceDefault();
const listeners = new Set<() => void>();
void SecureStore.getItemAsync(STORE_KEY)
  .then((v) => {
    if ((v === "en" || v === "ko") && v !== current) {
      current = v;
      listeners.forEach((l) => l());
    }
  })
  .catch(() => undefined);

export function getLanguage(): Lang {
  return current;
}

export function setLanguage(lang: Lang) {
  current = lang;
  void SecureStore.setItemAsync(STORE_KEY, lang).catch(() => undefined);
  listeners.forEach((l) => l());
}

/** Re-renders when the language changes; the root layout keys the app on it so every screen redraws. */
export function useLanguage(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

/** Translate an English UI string. `{name}` placeholders are filled from `vars`. */
export function t(en: string, vars?: Record<string, string | number>): string {
  const base = current === "ko" ? (KO[en] ?? en) : en;
  return vars ? base.replace(/\{(\w+)\}/g, (m: string, k: string) => (k in vars ? String(vars[k]) : m)) : base;
}

/** Locale for dates and numbers. */
export function locale(): string {
  return current === "ko" ? "ko-KR" : "en-AU";
}
