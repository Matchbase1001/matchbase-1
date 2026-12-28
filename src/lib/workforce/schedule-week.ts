import { breakTotals, hoursLabel } from "@/lib/workforce/break-totals";
import { formatEmploymentTypes } from "@/lib/domain/labels";
import type { WeeklyAvailability } from "@/lib/domain/types";
import type { AssignmentStatus, Employee, ShiftAssignment, ShiftDemand, ShiftStatus } from "@/lib/domain/workforce";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { rateOnDate, type RateCatalogueEntry } from "@/lib/workforce/pay-rate";

export type ScheduleChipStatus = AssignmentStatus | ShiftStatus | "unfilled";

export type ScheduleChip = {
  shiftId: string;
  assignmentId?: string;
  employeeId?: string;
  day: string;
  timeLabel: string;
  roleAbbrev: string;
  siteAbbrev: string;
  roleTitle: string;
  workplaceLabel: string;
  /** Display status: assignment status when assigned, else shift/unfilled. */
  status: ScheduleChipStatus;
  shiftStatus: ShiftStatus;
  hasGap: boolean;
  startsAt: string;
  endsAt: string;
  /** Paid hours for this stretch: span less unpaid breaks. */
  paidLabel: string;
  /** Planned unpaid and paid break minutes. */
  unpaidBreakMinutes: number;
  paidBreakMinutes: number;
};

export type ScheduleEmployeeRow = {
  /** True when a role filter is on and this is the employee's own role. */
  ownRole?: boolean;
  id: string;
  fullName: string;
  roleTitle: string;
  /** Display label such as "Part-time". Empty when the person has no type set. */
  employmentLabel: string;
  hourlyRateCents?: number;
  workplaceIds: string[];
  availability?: WeeklyAvailability;
  photoUrl?: string;
  cells: Record<string, ScheduleChip[]>;
};

export type ScheduleWeekModel = {
  dayColumns: string[];
  employees: ScheduleEmployeeRow[];
  openLane: Record<string, ScheduleChip[]>;
  labor: { estimatedCents: number; missingRates: number; ratedMinutes: number; unratedMinutes: number };
};

export type ShiftGapRow = {
  shift: ShiftDemand;
  gaps: { missing: number }[];
  uncoveredWorkerMinutes?: number;
};

function abbrev(text: string, max = 12): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}…`;
}

function formatTimeRange(startsAt: string, endsAt: string, timeZone: string): string {
  const fmt = new Intl.DateTimeFormat("en-AU", { timeZone, hour: "numeric", minute: "2-digit" });
  return `${fmt.format(new Date(startsAt))}–${fmt.format(new Date(endsAt))}`;
}

function chipStatus(assignment: ShiftAssignment | undefined, shift: ShiftDemand, hasGap: boolean): ScheduleChipStatus {
  if (assignment) return assignment.status;
  if (hasGap) return "unfilled";
  return shift.status;
}

function toChip(opts: {
  shift: ShiftDemand;
  day: string;
  assignment?: ShiftAssignment;
  hasGap: boolean;
}): ScheduleChip {
  const { shift, day, assignment, hasGap } = opts;
  const startsAt = assignment?.startsAt ?? shift.startsAt;
  const endsAt = assignment?.endsAt ?? shift.endsAt;
  const totals = breakTotals(assignment ? assignment.plannedBreaks ?? [] : shift.breaks ?? [], startsAt, endsAt);
  return {
    shiftId: shift.id,
    assignmentId: assignment?.id,
    employeeId: assignment?.employeeId,
    day,
    timeLabel: formatTimeRange(startsAt, endsAt, shift.timezone),
    roleAbbrev: abbrev(shift.roleTitle, 14),
    siteAbbrev: abbrev(shift.workplaceLabel, 10),
    roleTitle: shift.roleTitle,
    workplaceLabel: shift.workplaceLabel,
    status: chipStatus(assignment, shift, hasGap),
    shiftStatus: shift.status,
    hasGap,
    startsAt,
    endsAt,
    paidLabel: `${hoursLabel(totals.paidWorkMinutes)} paid`,
    unpaidBreakMinutes: totals.unpaidBreakMinutes,
    paidBreakMinutes: totals.paidBreakMinutes,
  };
}

export function weekDayColumns(weekMonday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDaysToDate(weekMonday, i));
}

export function shiftLocalDay(shift: Pick<ShiftDemand, "startsAt" | "timezone">): string {
  return zonedParts(shift.startsAt, shift.timezone).date;
}

/** Active employees optionally scoped to a workplace. */
export function activeEmployeesForWeek(
  employees: Employee[],
  orgId: string,
  workplaceId?: string,
): Employee[] {
  return employees
    .filter((e) => e.orgId === orgId && e.status === "active")
    .filter((e) => (workplaceId ? e.workplaceIds.includes(workplaceId) || e.workplaceIds.length === 0 : true))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export type ScheduleWeekFilters = {
  role?: string;
  q?: string;
  status?: string;
  gapsOnly?: boolean;
};

function matchesFilters(
  chip: ScheduleChip,
  filters: ScheduleWeekFilters,
): boolean {
  if (filters.role && chip.roleTitle.toLowerCase() !== filters.role.toLowerCase()) return false;
  if (filters.status) {
    const s = filters.status.toLowerCase();
    if (s === "gap" || s === "unfilled") {
      if (!chip.hasGap && chip.status !== "unfilled") return false;
    } else if (s === "draft" || s === "published" || s === "cancelled" || s === "completed") {
      if (chip.shiftStatus !== s) return false;
    } else if (chip.status !== s) {
      return false;
    }
  }
  return true;
}

/**
 * Build employee×day grid + open/unfilled lane + lightweight labor estimate.
 * Assignments that are declined/withdrawn are ignored. Gap computation is
 * supplied by the caller (confirmed-only coverage via shiftGaps).
 */
export function buildScheduleWeekModel(input: {
  weekMonday: string;
  employees: Employee[];
  gapRows: ShiftGapRow[];
  assignments: ShiftAssignment[];
  filters?: ScheduleWeekFilters;
  catalogue?: readonly RateCatalogueEntry[];
}): ScheduleWeekModel {
  const dayColumns = weekDayColumns(input.weekMonday);
  const weekEnd = dayColumns[6]!;
  const filters = input.filters ?? {};
  const q = filters.q?.trim().toLowerCase();

  const shiftById = new Map(input.gapRows.map((r) => [r.shift.id, r]));
  const activeAssignments = input.assignments.filter((a) => a.status !== "declined" && a.status !== "withdrawn");

  const employeeRows: ScheduleEmployeeRow[] = input.employees
    .filter((e) => (!q ? true : e.fullName.toLowerCase().includes(q) || e.roleTitle.toLowerCase().includes(q)))
    // A role filter matches the employee's own role (Manager, Supervisor…) or the shift's role.
    .map((e) => {
      const ownRole = Boolean(filters.role && e.roleTitle.toLowerCase() === filters.role.toLowerCase());
      const chipFilters = ownRole ? { ...filters, role: undefined } : filters;
      const cells: Record<string, ScheduleChip[]> = Object.fromEntries(dayColumns.map((d) => [d, []]));
      for (const a of activeAssignments.filter((x) => x.employeeId === e.id)) {
        const row = shiftById.get(a.shiftId);
        if (!row) continue;
        const day = zonedParts(a.startsAt, row.shift.timezone).date;
        if (day < input.weekMonday || day > weekEnd) continue;
        const chip = toChip({ shift: row.shift, day, assignment: a, hasGap: row.gaps.length > 0 });
        if (!matchesFilters(chip, chipFilters)) continue;
        if (filters.gapsOnly && !chip.hasGap) continue;
        cells[day]!.push(chip);
      }
      for (const d of dayColumns) cells[d]!.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      return {
        ownRole,
        id: e.id,
        fullName: e.fullName,
        roleTitle: e.roleTitle,
        employmentLabel: formatEmploymentTypes(e.employmentTypes),
        hourlyRateCents: e.hourlyRateCents,
        workplaceIds: e.workplaceIds,
        availability: e.availability,
        cells,
      };
    });

  // Hide employees with no chips when a status/role/gaps filter is active (search still lists people).
  const narrowing = Boolean(filters.role || filters.status || filters.gapsOnly);
  const employees = narrowing
    ? employeeRows.filter((row) => row.ownRole && !filters.status && !filters.gapsOnly ? true : dayColumns.some((d) => (row.cells[d] ?? []).length > 0))
    : employeeRows;

  const openLane: Record<string, ScheduleChip[]> = Object.fromEntries(dayColumns.map((d) => [d, []]));
  for (const row of input.gapRows) {
    if (!row.gaps.length) continue;
    const day = shiftLocalDay(row.shift);
    if (day < input.weekMonday || day > weekEnd) continue;
    const chip = toChip({ shift: row.shift, day, hasGap: true });
    const statusFilter = filters.status === "unfilled" || filters.status === "gap" ? undefined : filters.status;
    if (!matchesFilters(chip, { ...filters, status: statusFilter })) continue;
    if (q) {
      const hay = `${chip.roleTitle} ${chip.workplaceLabel}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    openLane[day]!.push(chip);
  }
  for (const d of dayColumns) openLane[d]!.sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  let estimatedCents = 0;
  let ratedMinutes = 0;
  let unratedMinutes = 0;
  const missingEmployeeIds = new Set<string>();
  const employeeById = new Map(input.employees.map((e) => [e.id, e]));
  for (const a of activeAssignments) {
    const row = shiftById.get(a.shiftId);
    if (!row) continue;
    const day = zonedParts(a.startsAt, row.shift.timezone).date;
    if (day < input.weekMonday || day > weekEnd) continue;
    // Estimate from proposed/accepted/confirmed — still contingent until confirmed for gaps,
    // but useful for planned labor display. Don't invent rates.
    const minutes = breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes;
    const employee = employeeById.get(a.employeeId);
    const dated = employee
      ? rateOnDate({
          confirmation: employee.instrumentConfirmation,
          policy: employee.contractPolicy,
          changes: employee.classificationChanges,
          entries: input.catalogue ?? [],
          onDate: day,
        })
      : null;
    const hasArrangement = Boolean(
      employee && (employee.instrumentConfirmation || employee.contractPolicy || employee.classificationChanges?.length),
    );
    const rate = dated?.contractualHourlyCents != null ? dated.contractualHourlyCents : hasArrangement ? null : employee?.hourlyRateCents;
    if (rate == null || rate <= 0) {
      missingEmployeeIds.add(a.employeeId);
      unratedMinutes += minutes;
    } else {
      estimatedCents += Math.round((minutes * rate) / 60);
      ratedMinutes += minutes;
    }
  }

  return {
    dayColumns,
    employees,
    openLane,
    labor: {
      estimatedCents,
      missingRates: missingEmployeeIds.size,
      ratedMinutes,
      unratedMinutes,
    },
  };
}

export function chipTone(status: ScheduleChipStatus): "neutral" | "positive" | "warning" | "danger" | "primary" {
  switch (status) {
    case "confirmed":
    case "published":
    case "completed":
      return "positive";
    case "accepted":
      return "primary";
    case "proposed":
    case "draft":
      return "warning";
    case "unfilled":
    case "cancelled":
    case "declined":
    case "withdrawn":
      return "danger";
    default:
      return "neutral";
  }
}
