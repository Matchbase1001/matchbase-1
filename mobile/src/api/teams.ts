import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** Matchbase Teams for employers (/api/v1/employer/teams/*) and staff (/employee/work). */

export interface TeamsWorkspace {
  id: string;
  label: string;
  location?: string;
  industry?: string;
  timezone: string;
  clockArea: { latitude: number; longitude: number; radiusM: number } | null;
}

export interface ShiftPerson {
  assignmentId: string;
  employeeId: string;
  name: string;
  status: string;
  startsAt: string;
  endsAt: string;
  version: number;
  paidMinutes: number;
  unpaidBreakMinutes: number;
  clock?: string;
}

export interface TeamsShift {
  shiftId: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  status: "draft" | "published" | "cancelled" | "completed";
  revision: number;
  headcount: number;
  open: number;
  people: ShiftPerson[];
}

export interface ClockLogEntry {
  employeeId: string;
  name: string;
  state: string;
  punches: { kind: string; at: string; method: "qr" | "gps" | "manager" | "app"; flagged: boolean }[];
}

export interface TeamsOverview {
  workspaces: TeamsWorkspace[];
  workspace: TeamsWorkspace | null;
  today?: string;
  todayShifts?: TeamsShift[];
  week?: { monday: string; shifts: number; drafts: number; openShifts: number };
  people?: { active: number; onboarding: number };
  approvals?: { shifts: number; leave: number; timesheets: number; fixes?: number };
  /** People 10+ minutes into today's shift without a clock-in. */
  late?: { employeeId: string; name: string; mobile: string | null; startsAt: string; endsAt: string; minutesLate: number }[];
  /** Every clock in, break and clock out today at this workplace, newest first. */
  clockLog?: ClockLogEntry[];
  credentials?: { employeeId: string; name: string; credential: string; expiresOn: string; daysLeft: number; expired: boolean; text: string }[];
  canEdit: boolean;
  canPublish: boolean;
  canApproveTime: boolean;
}

export interface TeamsSchedule {
  workspace: TeamsWorkspace;
  monday: string;
  timezone: string;
  days: { date: string; shifts: TeamsShift[] }[];
  draftCount: number;
  paidMinutes: number;
  canEdit: boolean;
  canPublish: boolean;
  /** Estimated wages for the week as rostered; null when you can't see payroll. */
  sales?: { forecastCents: number; actualCents: number; wagePercent: number | null } | null;
  cost?: { wagesCents: number; superCents: number; totalCents: number; byDay: Record<string, number>; byShift: Record<string, number>; missingRate: { employeeId: string; name: string }[] } | null;
}

/** "$1,234" from cents. */
export const dollars = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-AU")}`;

export interface TeamsPersonRow {
  id: string;
  name: string;
  roleTitle: string;
  type: string;
  typeLabel: string;
  status: string;
  minWeeklyHours: number | null;
  maxWeeklyHours: number | null;
  weekPaidMinutes: number;
  reliability?: { score: number | null; label: string };
  hasLogin: boolean;
}

export interface TeamsPerson {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  address: string | null;
  roleTitle: string;
  type: string;
  status: string;
  startDate: string;
  minWeeklyHours: number | null;
  maxWeeklyHours: number | null;
  hourlyRateCents?: number | null;
  /** Set when the person is on an annual salary. */
  annualSalaryCents?: number | null;
  canEditRate?: boolean;
  reliability?: { score: number | null; label: string; shifts: number; noShows: number; late: number; lateDrops: number };
  hasLogin: boolean;
  fromApplication: boolean;
  availability: { days: Record<string, { status: string; blocks: { start: number; end: number | null }[] }> } | null;
  unavailable: { date: string; startMinutes: number | null; endMinutes: number | null; note: string }[];
  upcoming: { assignmentId: string; startsAt: string; endsAt: string; status: string; shiftStatus: string; roleTitle: string; timezone: string; paidMinutes: number }[];
  canEdit: boolean;
}

export interface TeamsApprovals {
  workspace: TeamsWorkspace | null;
  approvalHours?: number;
  shifts: (ShiftPerson & { roleTitle: string; timezone: string; weekPaidMinutes: number })[];
  leave: { leaveId: string; employeeId: string; name: string; kind: string; startsAt: string; endsAt: string; note: string; hours: number | null }[];
  timesheets: { timesheetId: string; employeeId: string; name: string; startsAt: string; endsAt: string; timezone: string; paidMinutes: number; source: string }[];
  /** Swaps both people agreed to, waiting for you. */
  swaps?: import("./swaps").SwapLine[];
  /** Staff asking to fix their hours. Older servers send nothing. */
  fixes?: { correctionId: string; employeeId: string; name: string; reason: string; proposedStartsAt: string | null; proposedEndsAt: string | null; recordedStartsAt: string | null; recordedEndsAt: string | null; timezone: string; createdAt: string }[];
  canEdit: boolean;
  canApproveTime: boolean;
}

export interface MyWork {
  employments: {
    employmentId: string;
    orgName: string;
    workplaceLabel: string;
    roleTitle: string;
    status: string;
    availability: import("@domain/types").WeeklyAvailability | null;
    leave: { leaveId: string; kind: string; startsAt: string; endsAt: string; status: string; note: string; decisionReason: string }[];
    timesheets: { timesheetId: string; startsAt: string; endsAt: string; timezone: string; status: string; paidMinutes: number; returnReason: string }[];
    timeZone?: string;
    credentials?: { credential: string; expiresOn: string; daysLeft: number; expired: boolean; text: string }[];
    beforeFirstShift?: {
      tasks: { kind: string; label: string; status: string }[];
      payrollMissing: boolean;
      firstShift: { startsAt: string; endsAt: string; timezone: string; workplaceLabel: string; roleTitle: string } | null;
    };
    /** Estimated pay before tax for this week and next (empty when no pay rate is set). */
    pay?: { weekStart: string; grossCents: number; superCents: number }[];
    /** Monday of the current week. */
    thisWeek?: string;
    /** Last week, this week and the next two: rostered against worked, per day. */
    hours?: WeekHours[];
  }[];
}

export interface WeekHours {
  weekStart: string;
  plannedMinutes: number;
  workedMinutes: number;
  waitingMinutes: number;
  days: { date: string; plannedMinutes: number; workedMinutes: number; waitingMinutes: number }[];
}

const q = (workplaceId?: string, extra = "") => {
  const p = new URLSearchParams();
  if (workplaceId) p.set("workplaceId", workplaceId);
  if (extra) for (const [k, v] of new URLSearchParams(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const TEAMS_KEY = ["teams"] as const;

export function useTeamsOverview(workplaceId?: string) {
  return useQuery({ queryKey: [...TEAMS_KEY, "overview", workplaceId ?? ""], queryFn: () => api.get<TeamsOverview>(`/employer/teams/overview${q(workplaceId)}`) });
}
/** Several weeks at once (for the month calendar). Shares the cache with useTeamsSchedule. */
export function useTeamsScheduleWeeks(workplaceId: string | undefined, weeks: string[]) {
  return useQueries({
    queries: weeks.map((week) => ({
      queryKey: [...TEAMS_KEY, "schedule", workplaceId ?? "", week],
      enabled: Boolean(workplaceId),
      queryFn: () => api.get<TeamsSchedule>(`/employer/teams/schedule${q(workplaceId, `week=${week}`)}`),
    })),
  });
}

export function useTeamsSchedule(workplaceId: string | undefined, week: string) {
  return useQuery({
    queryKey: [...TEAMS_KEY, "schedule", workplaceId ?? "", week],
    enabled: Boolean(workplaceId),
    queryFn: () => api.get<TeamsSchedule>(`/employer/teams/schedule${q(workplaceId, `week=${week}`)}`),
  });
}
export function useTeamsPeople(workplaceId?: string) {
  return useQuery({
    queryKey: [...TEAMS_KEY, "people", workplaceId ?? ""],
    queryFn: () => api.get<{ people: TeamsPersonRow[]; canEdit: boolean; workspace: TeamsWorkspace | null }>(`/employer/teams/people${q(workplaceId)}`),
  });
}
export function useTeamsPerson(id: string) {
  return useQuery({ queryKey: [...TEAMS_KEY, "person", id], queryFn: () => api.get<TeamsPerson>(`/employer/teams/people/${encodeURIComponent(id)}`) });
}
export function useTeamsApprovals(workplaceId?: string) {
  return useQuery({ queryKey: [...TEAMS_KEY, "approvals", workplaceId ?? ""], queryFn: () => api.get<TeamsApprovals>(`/employer/teams/approvals${q(workplaceId)}`) });
}
export function useShiftOptions(shiftId: string) {
  return useQuery({
    queryKey: [...TEAMS_KEY, "options", shiftId],
    queryFn: () =>
      api.get<{ shiftId: string; revision: number; options: { employeeId: string; name: string; status: string; reason: string; fatal: boolean }[] }>(
        `/employer/teams/shifts/${encodeURIComponent(shiftId)}/options`,
      ),
  });
}
export function useMyWork() {
  return useQuery({ queryKey: ["employee", "work"], queryFn: () => api.get<MyWork>("/employee/work") });
}

/* Formatting */
export function timeIn(iso: string, tz: string) {
  return new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });
}
export function dayIn(iso: string, tz: string) {
  return new Date(iso).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
}
export const STATUS_LABEL: Record<string, string> = {
  proposed: "Waiting for them",
  accepted: "Needs your approval",
  confirmed: "Confirmed",
  draft: "Draft",
  published: "Published",
};
export const CLOCK_LABEL: Record<string, string> = { clocked_in: "Clocked in", on_break: "On break", clocked_out: "Clocked out", not_started: "Not in yet" };
