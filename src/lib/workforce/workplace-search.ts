import type { MemberLocations } from "@/lib/domain/types";
import type { Employee, ExtraHoursRequest, LeaveRecord, ShiftDemand, ShiftSwapRequest, AttendanceCorrection } from "@/lib/domain/workforce";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";

const LIMIT = 8;
const MAX_QUERY = 80;

export interface WorkplaceSearchAccess {
  canViewPeople: boolean;
  canViewRoster: boolean;
  canViewRequests: boolean;
  locations: MemberLocations;
}

export interface WorkplaceSearchHit {
  id: string;
  title: string;
  detail: string;
  href: string;
}

export interface WorkplaceSearchResult {
  people: WorkplaceSearchHit[];
  shifts: WorkplaceSearchHit[];
  requests: WorkplaceSearchHit[];
}

function cleanQuery(value: string): string {
  return value.replace(/[\u0000-\u001f]/g, "").trim().slice(0, MAX_QUERY).toLowerCase();
}

function labelInScope(locations: MemberLocations, label: string): boolean {
  if (locations === "all") return true;
  return locations.some((city) => label.toLowerCase().includes(city.trim().toLowerCase()));
}

function employeeInScope(employee: Employee, locations: MemberLocations, workplaces: readonly { id: string; label: string }[]): boolean {
  if (locations === "all") return true;
  const labels = employee.workplaceIds.map((id) => workplaces.find((workplace) => workplace.id === id)?.label ?? "");
  return labels.some((label) => labelInScope(locations, label));
}

function statusLabel(status: string): string {
  if (status === "pending") return "Waiting for a decision";
  if (status === "approved" || status === "accepted" || status === "confirmed") return "Approved";
  if (status === "declined") return "Declined";
  if (status === "withdrawn") return "Withdrawn";
  return status.replaceAll("_", " ");
}

export function searchWorkplaceRecords(input: {
  query: string;
  access: WorkplaceSearchAccess;
  employees: readonly Employee[];
  workplaces: readonly { id: string; label: string }[];
  shifts: readonly ShiftDemand[];
  swaps: readonly ShiftSwapRequest[];
  extraHours: readonly ExtraHoursRequest[];
  corrections: readonly AttendanceCorrection[];
}): WorkplaceSearchResult {
  const q = cleanQuery(input.query);
  const empty = { people: [], shifts: [], requests: [] };
  if (!q) return empty;
  const names = new Map(input.employees.map((employee) => [employee.id, employee.fullName]));
  const people = input.access.canViewPeople
    ? input.employees
        .filter((employee) => employee.fullName.toLowerCase().includes(q) || employee.roleTitle.toLowerCase().includes(q))
        .filter((employee) => employeeInScope(employee, input.access.locations, input.workplaces))
        .slice(0, LIMIT)
        .map((employee) => ({
          id: employee.id,
          title: employee.fullName,
          detail: employee.roleTitle,
          href: `/employer/employees/${employee.id}`,
        }))
    : [];
  const shifts = input.access.canViewRoster
    ? input.shifts
        .filter((shift) => shift.status !== "cancelled")
        .filter((shift) => labelInScope(input.access.locations, shift.workplaceLabel))
        .filter((shift) => shift.roleTitle.toLowerCase().includes(q) || shift.workplaceLabel.toLowerCase().includes(q))
        .slice(0, LIMIT)
        .map((shift) => ({
          id: shift.id,
          title: shift.roleTitle,
          detail: shift.workplaceLabel,
          href: `/employer/roster?week=${weekMondayParam(shift.startsAt, shift.timezone)}&workplaceId=${shift.workplaceId}&shiftId=${shift.id}`,
        }))
    : [];
  const personAllowed = (employeeId: string) => {
    const employee = input.employees.find((item) => item.id === employeeId);
    return Boolean(employee && employeeInScope(employee, input.access.locations, input.workplaces));
  };
  const requests = input.access.canViewRequests
    ? [
        ...input.employees.filter((employee) => personAllowed(employee.id)).flatMap((employee) =>
          (employee.leave ?? [])
            .filter((leave) => leaveMatches(leave, employee, q))
            .map((leave) => ({
              id: leave.id,
              title: leave.reportedAbsence ? "Absence" : "Leave",
              detail: `${employee.fullName} · ${statusLabel(leave.status)}`,
              href: `/employer/requests?tab=workplace&highlight=${leave.id}`,
            })),
        ),
        ...input.swaps
          .filter((swap) => personAllowed(swap.fromEmployeeId) && requestMatches(q, names.get(swap.fromEmployeeId), swap.status))
          .map((swap) => ({
            id: swap.id,
            title: "Shift swap",
            detail: `${names.get(swap.fromEmployeeId) ?? "Team member"} · ${statusLabel(swap.status)}`,
            href: `/employer/requests?tab=workplace&highlight=${swap.id}`,
          })),
        ...input.extraHours
          .filter((request) => personAllowed(request.employeeId) && requestMatches(q, names.get(request.employeeId), request.status))
          .map((request) => ({
            id: request.id,
            title: "Extra hours",
            detail: `${names.get(request.employeeId) ?? "Team member"} · ${statusLabel(request.status)}`,
            href: `/employer/requests?tab=workplace&highlight=${request.id}`,
          })),
        ...input.corrections
          .filter((correction) => personAllowed(correction.employeeId) && requestMatches(q, names.get(correction.employeeId), correction.status))
          .map((correction) => ({
            id: correction.id,
            title: "Time correction",
            detail: `${names.get(correction.employeeId) ?? "Team member"} · ${statusLabel(correction.status)}`,
            href: `/employer/requests?tab=workplace&highlight=${correction.id}`,
          })),
      ].slice(0, LIMIT)
    : [];
  return { people, shifts, requests };
}

function leaveMatches(leave: LeaveRecord, employee: Employee, query: string): boolean {
  return `${employee.fullName} ${leave.kind} ${leave.status}`.toLowerCase().includes(query);
}

function requestMatches(query: string, name: string | undefined, status: string): boolean {
  return `${name ?? ""} ${status} ${statusLabel(status)}`.toLowerCase().includes(query);
}
