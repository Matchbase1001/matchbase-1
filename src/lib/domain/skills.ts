/** Reference skill vocabulary by industry. Used for seeding, job criteria options and resume-text suggestions. */
export const SKILLS_BY_INDUSTRY: Record<string, string[]> = {
  Retail: ["Customer service", "Cash handling", "Visual merchandising", "Stock control", "POS systems", "Upselling", "Inventory counts", "Team leadership"],
  Hospitality: ["Barista", "Food handling", "Customer service", "Cash handling", "Rostering", "Inventory control", "Table service", "Team leadership"],
  Healthcare: ["Patient care", "Medication administration", "Clinical documentation", "Infection control", "Manual handling", "Dementia care", "Wound care", "Medical terminology"],
  Technology: ["React", "TypeScript", "Accessibility", "Node.js", "Testing", "Design systems", "Zendesk", "Technical writing", "SQL"],
  Administration: ["Microsoft Excel", "Scheduling", "Data entry", "Bookkeeping", "Customer service", "Records management", "Reception"],
  Logistics: ["Forklift operation", "Pick and pack", "Inventory control", "RF scanning", "Manual handling", "Route planning", "Safe driving"],
  Education: ["Lesson planning", "Child development", "Behaviour support", "Curriculum design", "Parent communication", "Inclusive education"],
  Manufacturing: ["Machine operation", "Quality inspection", "Lean manufacturing", "Blueprint reading", "Calipers", "Safety compliance", "Root cause analysis"],
};

export const ALL_SKILLS: string[] = Array.from(new Set(Object.values(SKILLS_BY_INDUSTRY).flat())).sort();

/** Returns the employer-filter spelling when the typed skill matches one, otherwise the trimmed text. */
export function canonicalSkill(input: string, vocabulary: readonly string[] = ALL_SKILLS): string {
  const trimmed = input.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  return vocabulary.find((skill) => skill.toLowerCase() === trimmed.toLowerCase()) ?? trimmed;
}
