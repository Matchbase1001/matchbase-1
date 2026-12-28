import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** Clock in / out for people on a team (GET/POST /api/v1/employee/clock). */
export interface ClockEmployment {
  employmentId: string;
  orgId?: string;
  orgName: string;
  roleTitle: string;
  state: string;
  lastPunchAt: string | null;
  lastPunchKind: string | null;
  areas: { workplaceId: string; label: string; latitude: number; longitude: number; radiusM: number }[];
  /** "scan" = must scan the QR code on the workplace tablet; "scan_or_location" = may. Older servers send nothing. */
  clockMethod?: "location" | "scan_or_location" | "scan";
}
export interface ClockStatus {
  employments: ClockEmployment[];
}
export type Kind = "clock_in" | "clock_out" | "break_start" | "break_end";

export const CLOCK_KEY = ["employee", "clock"] as const;

export function useClockStatus() {
  return useQuery({ queryKey: CLOCK_KEY, queryFn: () => api.get<ClockStatus>("/employee/clock") });
}
