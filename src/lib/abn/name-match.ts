/**
 * Suggests whether a typed organisation name belongs to an ABR record. It only
 * ever suggests: the person must still confirm, and a valid ABN never makes an
 * unrelated name acceptable.
 */

const OPTIONAL_SUFFIXES = [["proprietary", "limited"], ["pty", "limited"], ["pty", "ltd"], ["limited"], ["ltd"], ["pty"]];

export function normaliseName(name: string): string {
  let tokens = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[.,"()/\\:;!?-]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let stripped = true;
  while (stripped && tokens.length > 1) {
    stripped = false;
    for (const suffix of OPTIONAL_SUFFIXES) {
      const tail = tokens.slice(-suffix.length);
      if (tokens.length > suffix.length && tail.join(" ") === suffix.join(" ")) {
        tokens = tokens.slice(0, -suffix.length);
        stripped = true;
        break;
      }
    }
  }
  return tokens.join(" ");
}

function tokenSet(normalised: string) {
  return new Set(normalised.split(" ").filter(Boolean));
}

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

export type MatchKind = "likely" | "possible" | "none";

/** Compares two names. Same words in any order (e.g. "CITIZEN, JANE" and "Jane Citizen") count as the same name. */
export function compareNames(typed: string, official: string): MatchKind {
  const a = normaliseName(typed);
  const b = normaliseName(official);
  if (!a || !b) return "none";
  if (a === b) return "likely";
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (ta.size === tb.size && [...ta].every((t) => tb.has(t))) return "likely";
  const compactA = a.replace(/ /g, "");
  const compactB = b.replace(/ /g, "");
  if (compactA === compactB) return "likely";
  const shared = [...ta].filter((t) => tb.has(t)).length;
  const jaccard = shared / new Set([...ta, ...tb]).size;
  if (jaccard >= 0.6 || (Math.min(compactA.length, compactB.length) >= 5 && editDistance(compactA, compactB) <= 2)) return "possible";
  return "none";
}

export interface NameMatch {
  kind: MatchKind;
  /** The official name that matched best. */
  matched?: string;
}

export function officialNames(record: { legalName: string; businessNames: string[] }): string[] {
  return [...new Set([record.legalName, ...record.businessNames].filter(Boolean))];
}

/** Best match between the typed organisation/trading names and the legal name or any registered business name. */
export function matchNames(typed: { organisation: string; tradingName?: string }, record: { legalName: string; businessNames: string[] }): NameMatch {
  let best: NameMatch = { kind: "none" };
  const rank = { none: 0, possible: 1, likely: 2 };
  for (const t of [typed.organisation, typed.tradingName].filter((n): n is string => !!n?.trim())) {
    for (const official of officialNames(record)) {
      const kind = compareNames(t, official);
      if (rank[kind] > rank[best.kind]) best = { kind, matched: official };
    }
  }
  return best;
}
