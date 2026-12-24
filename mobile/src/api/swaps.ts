import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export interface SwapLine {
  swapId: string;
  status: "requested" | "accepted" | "approved" | "rejected" | "declined" | "withdrawn" | "expired";
  shiftId: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  roleTitle: string;
  workplaceLabel: string;
  fromEmployeeId: string;
  fromName: string;
  toEmployeeId: string | null;
  toName: string | null;
  note: string;
  createdAt: string;
}

export interface MySwap extends SwapLine {
  direction: "outgoing" | "incoming";
  orgName: string;
}

export const SWAPS_KEY = ["employee", "swaps"] as const;

export function useMySwaps() {
  return useQuery({ queryKey: SWAPS_KEY, queryFn: () => api.get<{ swaps: MySwap[] }>("/employee/swaps") });
}

export function useSwapOptions(assignmentId: string | undefined) {
  return useQuery({
    queryKey: ["employee", "swap-options", assignmentId],
    enabled: !!assignmentId,
    queryFn: () => api.get<{ options: { employeeId: string; name: string; note?: string }[] }>(`/employee/shifts/${assignmentId}/swap-options`),
  });
}

export const SWAP_STATUS: Record<string, { label: string; tone: "warning" | "positive" | "danger" | "neutral" }> = {
  requested: { label: "Waiting for teammate", tone: "warning" },
  accepted: { label: "Waiting for manager", tone: "warning" },
  approved: { label: "Swapped", tone: "positive" },
  rejected: { label: "Manager said no", tone: "danger" },
  declined: { label: "Teammate said no", tone: "danger" },
};
