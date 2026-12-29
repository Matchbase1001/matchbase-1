import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** The employee side of Teams: shift details, this week against the contract, fixing hours, the calendar link. */
export type CoworkerVisibility = "everyone" | "area" | "hidden";

export interface Coworker {
  name: string;
  role: string;
  startsAt: string;
  endsAt: string;
  lead: boolean;
}

export interface ShiftDetails {
  assignmentId: string;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  area: string;
  paidMinutes: number;
  breaks: { startsAt: string; endsAt: string; paid: boolean }[];
  place: { label: string; address: string; notes: string; latitude: number | null; longitude: number | null };
  orgName: string;
  /** Null when the employer hides who else is working. */
  team: {
    mode: CoworkerVisibility;
    total: number;
    /** A big shift: people are grouped by area and only mine is listed. */
    grouped: boolean;
    leads: Coworker[];
    area: string;
    people: Coworker[];
    otherAreas: { area: string; count: number }[];
  } | null;
}

export interface MyWeek {
  jobs: {
    employmentId: string;
    orgName: string;
    employmentType: string | null;
    weekStart: string;
    rosteredMinutes: number;
    workedMinutes: number;
    minWeeklyHours: number | null;
    maxWeeklyHours: number | null;
  }[];
}

export interface FixRequest {
  id: string;
  employmentId: string;
  orgName: string;
  status: "pending" | "approved" | "rejected" | string;
  reason: string;
  proposedStartsAt: string | null;
  proposedEndsAt: string | null;
  timesheetId: string | null;
  reviewReason: string | null;
  createdAt: string;
}

export interface StaffInfoOverview {
  workplaces: { id: string; label: string; address: string; notes: string; coworkers: CoworkerVisibility }[];
  canEdit: boolean;
}

export const FIX_KEY = ["employee", "fix-requests"] as const;
export const WEEK_KEY = ["employee", "week"] as const;

export function useShiftDetails(assignmentId: string | undefined) {
  return useQuery({
    queryKey: ["employee", "shift-details", assignmentId ?? ""],
    enabled: Boolean(assignmentId),
    queryFn: () => api.get<ShiftDetails>(`/employee/shifts/${encodeURIComponent(assignmentId!)}/details`),
  });
}
export function useMyWeek() {
  return useQuery({ queryKey: WEEK_KEY, queryFn: () => api.get<MyWeek>("/employee/week") });
}
export function useFixRequests() {
  return useQuery({ queryKey: FIX_KEY, queryFn: () => api.get<{ requests: FixRequest[] }>("/employee/fix-requests") });
}
export function useCalendarLink(enabled = true) {
  return useQuery({ queryKey: ["employee", "calendar-link"], enabled, staleTime: Infinity, queryFn: () => api.get<{ https: string; webcal: string }>("/employee/calendar-link") });
}
export function useStaffInfo() {
  return useQuery({ queryKey: ["teams", "staff-info"], queryFn: () => api.get<StaffInfoOverview>("/employer/teams/staff-info") });
}

/** Apple Maps on iPhone, Google Maps elsewhere, by coordinates when we have them. */
export function directionsUrl(place: ShiftDetails["place"], ios: boolean): string | null {
  const dest = place.latitude != null && place.longitude != null ? `${place.latitude},${place.longitude}` : place.address || null;
  if (!dest) return null;
  const q = encodeURIComponent(dest);
  return ios ? `https://maps.apple.com/?daddr=${q}` : `https://www.google.com/maps/dir/?api=1&destination=${q}`;
}
