"use client";

const KEY = "mf-schedule-scroll";
let triggerKey: string | null = null;

export function rememberCreateTrigger(key: string) {
  triggerKey = key;
}

/** Move focus back to the “+” that opened the panel, without scrolling the page. */
export function restoreCreateTriggerFocus(): boolean {
  if (!triggerKey || typeof document === "undefined") return false;
  const el = document.querySelector<HTMLElement>(`[data-create-trigger="${CSS.escape(triggerKey)}"]`);
  triggerKey = null;
  if (!el) return false;
  el.focus({ preventScroll: true });
  return true;
}

export function saveScheduleScroll(x: number, y: number) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ x, y }));
  } catch {
    /* private mode */
  }
}

export function readScheduleScroll(): { x: number; y: number } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof v.x === "number" && typeof v.y === "number") return { x: v.x, y: v.y };
  } catch {
    /* ignore */
  }
  return null;
}
