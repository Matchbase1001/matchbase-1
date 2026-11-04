import "server-only";

import type { Permission } from "@/lib/access/permissions";
import {
  resolveRecordEnquiry,
  type EnquiryAbout,
  type EnquiryActor,
  type RecordEnquiryResult,
  type RecordEnquiryState,
} from "@/lib/workforce/record-enquiry";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrganisationBrief } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";

async function loadSupabaseEnquiryState(orgId: string): Promise<RecordEnquiryState> {
  const repo = getWorkforceRepo();
  const [employees, timesheets, corrections, assignments, shifts] = await Promise.all([
    repo.listEmployees(orgId),
    repo.listTimesheets(orgId),
    repo.listAttendanceCorrections(orgId),
    repo.listShiftAssignments(orgId),
    repo.listShiftDemands(orgId),
  ]);
  // Touch org brief so missing workplaces fail clearly rather than inventing labels.
  await loadOrganisationBrief(orgId);
  return {
    employees,
    timesheets,
    attendanceCorrections: corrections,
    shiftAssignments: assignments,
    shiftDemands: shifts,
    // Payslips / pay runs / members remain incomplete under supabase — omit rather than invent.
    payslips: [],
    payRuns: [],
    members: [],
    permissionSets: [],
    users: employees.filter((e) => e.userId).map((e) => ({ id: e.userId!, name: e.fullName })),
  };
}

/**
 * Load an authorised record-enquiry subject for Messages.
 * Demo: full graph via wf(db()). Supabase: workforce repo subjects (timesheet/shift/correction);
 * payslip enquiry still incomplete until payslip adapter ships.
 */
export async function loadAuthorisedRecordEnquiry(args: {
  actorUserId: string;
  side: "employer" | "employee";
  orgId?: string;
  permissions: readonly Permission[];
  isOrgMember: boolean;
  about?: string | null;
  aboutId?: string | null;
  employmentId?: string;
}): Promise<RecordEnquiryResult> {
  if (!args.about || !args.aboutId) {
    return { ok: false, reason: "invalid" };
  }

  const actor: EnquiryActor = {
    userId: args.actorUserId,
    side: args.side,
    orgId: args.orgId,
    permissions: args.permissions,
    isOrgMember: args.isOrgMember,
  };

  if (dataMode() === "demo") {
    return resolveRecordEnquiry({
      state: wf(db()),
      actor,
      about: args.about,
      aboutId: args.aboutId,
      employmentId: args.employmentId,
    });
  }

  if (!args.orgId) {
    return { ok: false, reason: "not_found", about: args.about as EnquiryAbout, aboutId: args.aboutId };
  }

  if (args.about === "payslip") {
    // Payslip storage adapter still D — do not invent from demo.
    return { ok: false, reason: "not_found", about: "payslip", aboutId: args.aboutId };
  }

  const state = await loadSupabaseEnquiryState(args.orgId);
  return resolveRecordEnquiry({
    state,
    actor,
    about: args.about,
    aboutId: args.aboutId,
    employmentId: args.employmentId,
  });
}
