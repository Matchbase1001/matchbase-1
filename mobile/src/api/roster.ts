import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** Rostering for staff and employers (/api/v1/employee/shifts, /employee/unavailable, /employer/auto-roster). */
export interface MyShift {
  assignmentId: string;
  employmentId: string;
  orgName: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  status: string;
  paidMinutes: number;
  unpaidBreakMinutes: number;
  paidBreakMinutes: number;
  canCancel: boolean;
  waitingForApproval: boolean;
}

export interface PickupShift {
  shiftId: string;
  employmentId: string;
  orgName: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  paidMinutes: number;
  weekPaidMinutesAfter: number;
  needsApproval: boolean;
  approvalHours: number;
}

export const PICKUP_KEY = ["employee", "pickup"] as const;

export function usePickupShifts() {
  return useQuery({ queryKey: PICKUP_KEY, queryFn: () => api.get<{ shifts: PickupShift[]; approvalHours: number }>("/employee/pickup") });
}

export interface UnavailableEntry {
  date: string;
  startMinutes?: number | null;
  endMinutes?: number | null;
  note?: string;
}

export interface UnavailableEmployment {
  employmentId: string;
  orgName: string;
  roleTitle: string;
  entries: UnavailableEntry[];
}

export const SHIFTS_KEY = ["employee", "shifts"] as const;
export const UNAVAILABLE_KEY = ["employee", "unavailable"] as const;

export function useMyShifts() {
  return useQuery({ queryKey: SHIFTS_KEY, queryFn: () => api.get<{ shifts: MyShift[] }>("/employee/shifts") });
}

export function useUnavailable() {
  return useQuery({ queryKey: UNAVAILABLE_KEY, queryFn: () => api.get<{ employments: UnavailableEmployment[] }>("/employee/unavailable") });
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export interface StaffingNeed {
  start: number;
  end: number;
  people: number;
}
export interface StaffingDay {
  open: number | null;
  close: number | null;
  needs: StaffingNeed[];
}
export interface StaffingPlan {
  days: Record<Weekday, StaffingDay>;
  minShiftMinutes: number;
  maxShiftMinutes: number;
  roleTitle: string;
  cancelCutoffHours?: number;
  weeklyApprovalHours?: number;
  updatedAt?: string;
}
export interface StaffingPlanResponse {
  workplaceId: string;
  workplaces: { id: string; label: string }[];
  plan: StaffingPlan;
  canEdit: boolean;
  canPublish: boolean;
}
export interface AutoRosterPreview {
  workplaceLabel: string;
  planReady: boolean;
  shifts: { employeeId: string; name: string; date: string; startMinutes: number; endMinutes: number; paidMinutes: number; unpaidMinutes: number; forHours?: boolean }[];
  uncovered: { date: string; startMinutes: number; endMinutes: number; missing: number }[];
  people: { id: string; name: string; minWeeklyHours?: number; shortMinutes: number; existingPaidMinutes: number; addedPaidMinutes: number }[];
  totals: { neededPersonMinutes: number; coveredPersonMinutes: number; shiftCount: number };
  /** People for the open places on shifts already in the week. */
  fills?: { shiftId: string; employeeId: string; name: string; roleTitle: string; startsAt: string; endsAt: string; timezone: string; basis: "available" | "unconfirmed" }[];
  gaps?: { shiftId: string; roleTitle: string; startsAt: string; endsAt: string; timezone: string; missing: number; why: string }[];
  draftCount: number;
  canEdit: boolean;
  canPublish: boolean;
}

export function useStaffingPlan(workplaceId?: string) {
  return useQuery({
    queryKey: ["employer", "staffing-plan", workplaceId ?? ""],
    queryFn: () => api.get<StaffingPlanResponse>(`/employer/staffing-plan${workplaceId ? `?workplaceId=${encodeURIComponent(workplaceId)}` : ""}`),
  });
}

/** Clock time such as 9:30am. */
export function clock(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Local date YYYY-MM-DD for the phone's time zone. */
export function localDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function dateLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** Monday of the week holding this date. */
export function mondayOf(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - day);
  return localDate(x);
}
