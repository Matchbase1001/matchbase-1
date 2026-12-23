import type { Workplace } from "@/lib/domain/types";

export function mapWorkplaceRow(row: Record<string, unknown>): Workplace {
  const industry = row.industry;
  return {
    id: String(row.id),
    label: String(row.label ?? ""),
    location: row.location ? String(row.location) : undefined,
    timezone: row.timezone ? String(row.timezone) : undefined,
    industry:
      industry === "retail" || industry === "hospitality" || industry === "restaurants" || industry === "other"
        ? industry
        : undefined,
  };
}
