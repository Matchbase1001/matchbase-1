import type { JobStatus } from "@/lib/domain/types";

/** The jobs list's status tab. Shared by the server page and the client list. */
export type StatusFilter = JobStatus | "all";

export const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "draft", label: "Drafts" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];

/** Reads a `?status=` value (links such as "Save as draft" land on `?status=draft`). */
export function parseStatusFilter(value: string | string[] | undefined): StatusFilter {
  const v = Array.isArray(value) ? value[0] : value;
  return STATUS_FILTERS.find((f) => f.value === v)?.value ?? "all";
}
