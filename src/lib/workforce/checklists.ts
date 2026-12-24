/** Daily checklists per workspace (opening, closing, cleaning, stock count …). */
export interface Checklist {
  id: string;
  orgId: string;
  workplaceId: string;
  title: string;
  items: string[];
  createdAt: string;
  /** Ticks by local date (YYYY-MM-DD) → item index → who and when. Last 30 days are kept. */
  runs: Record<string, Record<string, { by: string; at: string }>>;
}

export function pruneRuns(runs: Checklist["runs"], today: string): Checklist["runs"] {
  const cut = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
  return Object.fromEntries(Object.entries(runs).filter(([d]) => d >= cut));
}

export function validateChecklist(title: string, items: string[]): string | null {
  if (title.trim().length < 2) return "Give the checklist a name.";
  const clean = items.map((i) => i.trim()).filter(Boolean);
  if (!clean.length) return "Add at least one item.";
  if (clean.length > 40) return "Up to 40 items per checklist.";
  return null;
}
