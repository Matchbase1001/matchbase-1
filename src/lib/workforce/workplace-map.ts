import { workplaceFromRow, type Workplace } from "@/lib/domain/types";

export function mapWorkplaceRow(row: Record<string, unknown>): Workplace {
  return workplaceFromRow(row);
}
