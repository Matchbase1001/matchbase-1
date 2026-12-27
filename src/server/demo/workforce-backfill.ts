import { emptyAvailability } from "@/lib/domain/time";
import { nextWeekdayDate, zonedTimeToUtc } from "@/lib/workforce/intervals";
import { ensureDemoSuperPaymentHistory } from "@/lib/payroll/super-batches";
import { newId } from "@/server/util/ids";
import { consolidateDuplicateEmployees } from "./employee-dedupe";
import type { DemoState } from "./state";

export const WF = {
  shiftSaturday: "wf_shift_saturday",
  ava: "wf_emp_ava",
  ben: "wf_emp_ben",
  schedule: "wf_schedule_weekly",
} as const;

/** Ten Northwind demo staff for Workplace → My Team (idempotent fixed IDs). */
const DEMO_TEAM: {
  id: string;
  fullName: string;
  email: string;
  roleTitle: string;
  employmentTypes: ("part_time" | "casual" | "full_time")[];
  startDate: string;
  status: "active" | "onboarding" | "ended";
  teamAccess: "user" | "admin";
  kioskCode: string;
  lastLoginAt: string;
  skills: string[];
}[] = [
  {
    id: WF.ava,
    fullName: "Ava Nguyen",
    email: "ava.nguyen@northwind.demo",
    roleTitle: "Retail Team Member",
    employmentTypes: ["part_time"],
    startDate: "2026-01-05",
    status: "active",
    teamAccess: "user",
    kioskCode: "4821",
    lastLoginAt: "2026-10-28T09:12:00Z",
    skills: ["Customer service", "Point of sale"],
  },
  {
    id: WF.ben,
    fullName: "Ben Carter",
    email: "ben.carter@northwind.demo",
    roleTitle: "Retail Team Member",
    employmentTypes: ["casual"],
    startDate: "2026-02-02",
    status: "active",
    teamAccess: "user",
    kioskCode: "1937",
    lastLoginAt: "2026-10-27T14:40:00Z",
    skills: ["Customer service"],
  },
  {
    id: "wf_emp_priya",
    fullName: "Priya Sharma",
    email: "priya.sharma@northwind.demo",
    roleTitle: "Store Manager",
    employmentTypes: ["full_time"],
    startDate: "2025-03-12",
    status: "active",
    teamAccess: "user",
    kioskCode: "5502",
    lastLoginAt: "2026-10-30T08:05:00Z",
    skills: ["Leadership", "Rostering"],
  },
  {
    id: "wf_emp_lachlan",
    fullName: "Lachlan Brooks",
    email: "lachlan.brooks@northwind.demo",
    roleTitle: "Team Leader",
    employmentTypes: ["full_time"],
    startDate: "2025-08-18",
    status: "active",
    teamAccess: "user",
    kioskCode: "7740",
    lastLoginAt: "2026-10-29T16:22:00Z",
    skills: ["Customer service", "Training"],
  },
  {
    id: "wf_emp_sophie",
    fullName: "Sophie Tan",
    email: "sophie.tan@northwind.demo",
    roleTitle: "Retail Team Member",
    employmentTypes: ["part_time"],
    startDate: "2026-04-01",
    status: "active",
    teamAccess: "user",
    kioskCode: "2268",
    lastLoginAt: "2026-10-26T11:18:00Z",
    skills: ["Visual merchandising"],
  },
  {
    id: "wf_emp_jordan",
    fullName: "Jordan Hale",
    email: "jordan.hale@northwind.demo",
    roleTitle: "Casual Retail Assistant",
    employmentTypes: ["casual"],
    startDate: "2026-06-15",
    status: "active",
    teamAccess: "user",
    kioskCode: "9014",
    lastLoginAt: "2026-10-25T18:03:00Z",
    skills: ["Customer service"],
  },
  {
    id: "wf_emp_mei",
    fullName: "Mei Chen",
    email: "mei.chen@northwind.demo",
    roleTitle: "Visual Merchandiser",
    employmentTypes: ["part_time"],
    startDate: "2026-03-20",
    status: "active",
    teamAccess: "user",
    kioskCode: "3385",
    lastLoginAt: "2026-10-30T10:44:00Z",
    skills: ["Visual merchandising", "Styling"],
  },
  {
    id: "wf_emp_oliver",
    fullName: "Oliver Grant",
    email: "oliver.grant@northwind.demo",
    roleTitle: "Stock Controller",
    employmentTypes: ["full_time"],
    startDate: "2025-11-03",
    status: "active",
    teamAccess: "user",
    kioskCode: "6172",
    lastLoginAt: "2026-10-29T07:55:00Z",
    skills: ["Inventory", "Receiving"],
  },
  {
    id: "wf_emp_freya",
    fullName: "Freya Walsh",
    email: "freya.walsh@northwind.demo",
    roleTitle: "Cafe Attendant",
    employmentTypes: ["casual"],
    startDate: "2026-07-08",
    status: "active",
    teamAccess: "user",
    kioskCode: "4409",
    lastLoginAt: "2026-10-20T12:00:00Z",
    skills: ["Food handling"],
  },
  {
    id: "wf_emp_nate",
    fullName: "Nate Okonkwo",
    email: "nate.okonkwo@northwind.demo",
    roleTitle: "Security Officer",
    employmentTypes: ["part_time"],
    startDate: "2024-09-01",
    status: "active",
    teamAccess: "user",
    kioskCode: "1288",
    lastLoginAt: "2026-10-28T15:20:00Z",
    skills: ["Security", "Crowd control"],
  },
];

function satAvailability(start: number, end: number) {
  const av = emptyAvailability("Australia/Sydney");
  av.days.sat = { status: "available", blocks: [{ start, end }] };
  return av;
}

/**
 * Adds workforce collections to saved demo data without reseeding, plus the
 * deterministic Saturday scenario for Northwind (idempotent by fixed IDs):
 * needs 3 on Saturday 09:00–17:00 Sydney, Ava covers fully, Ben 09:00–13:00.
 */
export function ensureWorkforce(state: DemoState, now: Date = new Date()): DemoState {
  // Live workforce slices have employees and shifts, and no demo organisations.
  // Seeding Northwind onto that slice would throw and take down Schedule.
  if (!Array.isArray(state.organisations)) return state;
  state.employees ??= [];
  state.shiftDemands ??= [];
  state.shiftAssignments ??= [];
  state.scheduleTemplates ??= [];
  state.shiftSwapRequests ??= [];
  state.recruitmentRequests ??= [];
  state.offers ??= [];
  state.contracts ??= [];
  state.onboardingTasks ??= [];
  state.payrollProfiles ??= [];
  state.paySchedules ??= [];
  state.payrollHandoffs ??= [];
  state.timesheets ??= [];
  state.attendanceEvents ??= [];
  state.attendanceCorrections ??= [];
  state.payRuns ??= [];
  state.payslips ??= [];
  state.abaExports ??= [];
  state.paymentSubmissions ??= [];
  state.stpSubmissions ??= [];
  state.superSandboxSubmissions ??= [];
  state.outboxEvents ??= [];
  state.employmentInvitations ??= [];
  state.employeeImportBatches ??= [];
  state.offboardingCases ??= [];

  consolidateDuplicateEmployees(state);
  // Call after collections exist; function is declared below (hoisted).
  void seedDemoSuperBatches(state);

  const at = now.toISOString();
  const TEAM_DEMO_REVISION = 2;
  const resetTeamLayout = state.teamDemoRevision !== TEAM_DEMO_REVISION;

  for (const org of state.organisations) {
    // Demo staff belong to established demo companies. A fresh employer, including
    // Hybe, keeps an empty directory until people are invited or added.
    if (org.id !== "org_northwind" && org.id !== "org_harbourline") continue;
    if (!org.workplaces?.length) continue;
    const workplaceId = org.workplaces[0]!.id;
    for (const row of DEMO_TEAM) {
      // Northwind keeps stable roster IDs; every other org gets org-scoped copies for My Team.
      const empId = org.id === "org_northwind" ? row.id : `${row.id}__${org.id}`;
      const email =
        org.id === "org_northwind"
          ? row.email
          : row.email.replace("@northwind.demo", `@${org.id.replace(/^org_/, "")}.demo`);
      const existing = state.employees.find((e) => e.id === empId);
      if (existing) {
        existing.kioskCode ??= row.kioskCode;
        existing.lastLoginAt ??= row.lastLoginAt;
        existing.addedByName ??= "Maya Chen";
        if (resetTeamLayout) {
          existing.teamAccess = "user";
          existing.status = "active";
          existing.endDate = undefined;
        } else {
          existing.teamAccess ??= row.teamAccess;
        }
        continue;
      }
      state.employees.push({
        id: empId,
        orgId: org.id,
        fullName: row.fullName,
        email,
        workplaceIds: [workplaceId],
        roleTitle: row.roleTitle,
        skills: row.skills,
        qualifications: row.id === WF.ava ? [{ name: "RSA", expiresAt: "2027-06-30", source: "evidence_uploaded" }] : [],
        employmentTypes: row.employmentTypes,
        startDate: row.startDate,
        status: row.status,
        teamAccess: row.teamAccess,
        kioskCode: row.kioskCode,
        lastLoginAt: row.lastLoginAt,
        addedByName: "Maya Chen",
        availability:
          org.id === "org_northwind" && row.id === WF.ava
            ? satAvailability(540, 1020)
            : org.id === "org_northwind" && row.id === WF.ben
              ? satAvailability(540, 780)
              : undefined,
        leave: [],
        maxWeeklyHours: row.employmentTypes.includes("full_time") ? 38 : 30,
        rulesVerified: true,
        version: 1,
        createdAt: row.startDate + "T00:00:00.000Z",
        updatedAt: at,
      });
    }
  }
  for (const emp of state.employees) {
    if (emp.availability) continue;
    if (emp.fullName === "Freya Walsh") {
      const av = emptyAvailability("Australia/Sydney");
      av.days.tue = { status: "unavailable", blocks: [] };
      emp.availability = av;
    } else if (emp.fullName === "Sophie Tan") {
      const av = emptyAvailability("Australia/Sydney");
      av.days.tue = {
        status: "available",
        blocks: [
          { start: 9 * 60, end: 14 * 60 },
          { start: 18 * 60, end: 24 * 60 },
        ],
      };
      emp.availability = av;
    }
  }
  if (resetTeamLayout) state.teamDemoRevision = TEAM_DEMO_REVISION;

  // Ensure every employee has a minimal payroll profile stub for exception surfaces.
  for (const emp of state.employees) {
    if (state.payrollProfiles!.some((p) => p.employeeId === emp.id)) continue;
    state.payrollProfiles!.push({
      id: newId("ppr"),
      orgId: emp.orgId,
      employeeId: emp.id,
      taxDeclarationStatus: "missing",
      bankStatus: "missing",
      superStatus: "missing",
      updatedAt: at,
      version: 1,
    });
  }

  const orgId = "org_northwind";
  if (!state.organisations.some((o) => o.id === orgId)) return state;
  if (!state.paySchedules.some((s) => s.id === WF.schedule)) {
    state.paySchedules.push({ id: WF.schedule, orgId, label: "Weekly (synthetic demo)", frequency: "weekly", payDay: "Friday" });
  }
  const date = nextWeekdayDate(now, 5, "Australia/Sydney"); // Saturday
  const startsAt = zonedTimeToUtc(date, 9 * 60, "Australia/Sydney").toISOString();
  const endsAt = zonedTimeToUtc(date, 17 * 60, "Australia/Sydney").toISOString();
  if (!state.shiftDemands.some((s) => s.id === WF.shiftSaturday)) {
    state.shiftDemands.push({
      id: WF.shiftSaturday, orgId, workplaceId: "wp_northwind_sydney", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member",
      requiredSkills: ["Customer service"], preferredSkills: ["Visual merchandising"], requiredQualifications: [],
      startsAt, endsAt, timezone: "Australia/Sydney", requiredHeadcount: 3, breaks: [], status: "published", revision: 1,
      createdBy: "usr_maya", createdAt: at, updatedAt: at,
    });
    state.shiftAssignments.push(
      { id: "wf_asn_ava_sat", orgId, shiftId: WF.shiftSaturday, employeeId: WF.ava, startsAt, endsAt, status: "confirmed", version: 1, createdAt: at, updatedAt: at },
      { id: "wf_asn_ben_sat", orgId, shiftId: WF.shiftSaturday, employeeId: WF.ben, startsAt, endsAt: zonedTimeToUtc(date, 13 * 60, "Australia/Sydney").toISOString(), status: "confirmed", version: 1, createdAt: at, updatedAt: at },
    );
  }
  return state;
}

export function needsWorkforce(state: DemoState): boolean {
  return !state.employees || !state.shiftDemands;
}

/** Seeds Automatic Super paid + unpaid batches per org that has employees but no super history. */
export function seedDemoSuperBatches(state: DemoState): boolean {
  state.payRuns ??= [];
  const byOrg = new Map<string, string[]>();
  for (const e of state.employees ?? []) {
    if (e.status === "ended" || e.status === "inactive") continue;
    const list = byOrg.get(e.orgId) ?? [];
    list.push(e.id);
    byOrg.set(e.orgId, list);
  }
  const orgs = [...byOrg.entries()].map(([orgId, employeeIds]) => ({
    orgId,
    employeeIds,
    payScheduleId: (state.paySchedules ?? []).find((s) => s.orgId === orgId)?.id,
  }));
  return ensureDemoSuperPaymentHistory(state.payRuns, orgs);
}
