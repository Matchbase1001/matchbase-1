/**
 * Suggest which Xero earnings rate each pay category should use, from the
 * names of the earnings rates already set up in the organisation's Xero
 * (Payroll settings → Pay items). Only suggestions: the employer checks and
 * saves them. Nothing is guessed when no name fits.
 */
import { PAY_CATEGORIES, type PayCategory } from "./hours";
import type { CategoryCodes } from "./formats";

export interface NamedRate {
  id: string;
  name: string;
}

const WORDS: Record<PayCategory, RegExp[]> = {
  ordinary: [/\bordinary\b/, /\bbase\b/, /\bnormal\b/],
  evening: [/after\s*6\s*pm/, /\b6\s*pm\b/, /\bevening\b/, /\blate\b/, /after\s*7\s*pm/, /after\s*10\s*pm/],
  night: [/\bnight\b/, /early\s*morning/, /before\s*7\s*am/, /midnight/],
  saturday: [/\bsat(urday)?\b/],
  sunday: [/\bsun(day)?\b/],
  public_holiday: [/public\s*hol/, /\bp\.?\s*h\.?\b/, /\bholiday\b/],
  overtime: [/\bovertime\b.*(first|1\.5|150|time and a half|x\s*1\.5)/, /(first|1\.5|150).*\bovertime\b/, /\bovertime\b/, /\bo\/?t\b/],
  overtime_extended: [/\bovertime\b.*(after|double|2\.0|200|x\s*2)/, /(double|200|2\.0).*\bovertime\b/, /double\s*time/],
  public_holiday_overtime: [/public\s*hol.*overtime/, /overtime.*public\s*hol/],
};

const isCasual = (n: string) => /\bcasual\b/.test(n);
const isOvertime = (n: string) => /\bovertime\b|\bo\/?t\b|double\s*time/.test(n);
const isHoliday = (n: string) => /public\s*hol|\bholiday\b/.test(n);

function fits(category: PayCategory, n: string): number {
  // Keep categories apart: a "Saturday overtime" rate is not the Saturday rate.
  const overtimeKind = category === "overtime" || category === "overtime_extended" || category === "public_holiday_overtime";
  if (overtimeKind !== isOvertime(n)) return 0;
  if (category !== "public_holiday" && category !== "public_holiday_overtime" && isHoliday(n)) return 0;
  if (category === "overtime" && /double|after|2\.0|200/.test(n)) return 0;
  if (category === "ordinary" && /\b(sat|sun|saturday|sunday|evening|night|6\s*pm|7\s*pm)\b/.test(n)) return 0;
  const list = WORDS[category];
  const i = list.findIndex((re) => re.test(n));
  return i < 0 ? 0 : list.length - i;
}

/** Best earnings rate per category, for permanent staff and (when the name says casual) for casuals. */
export function suggestEarningsRates(rates: readonly NamedRate[]): CategoryCodes {
  const out: CategoryCodes = {};
  for (const casual of [false, true]) {
    for (const c of PAY_CATEGORIES) {
      let best: { id: string; score: number } | null = null;
      for (const r of rates) {
        const n = r.name.toLowerCase();
        if (isCasual(n) !== casual) continue;
        const score = fits(c, n);
        if (score && (!best || score > best.score)) best = { id: r.id, score };
      }
      if (best) out[(casual ? `casual_${c}` : c) as keyof CategoryCodes] = best.id;
    }
  }
  return out;
}

/** Saved choices win; suggestions fill only what is empty. */
export function withSuggestions(saved: CategoryCodes, rates: readonly NamedRate[]): { codes: CategoryCodes; filled: number } {
  const suggested = suggestEarningsRates(rates);
  const codes: CategoryCodes = { ...saved };
  let filled = 0;
  for (const [k, v] of Object.entries(suggested) as [keyof CategoryCodes, string][]) {
    if (!codes[k]) {
      codes[k] = v;
      filled++;
    }
  }
  return { codes, filled };
}
