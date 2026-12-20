import "server-only";

import { redirect } from "next/navigation";
import type { Application, AuditLog, Candidate, Job, OrgMember, Organisation, SupportIssue, User } from "@/lib/domain/types";
import { PORTAL_PASSWORD } from "@/server/auth/portal-admin";
import { requirePortalAdmin } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { loadLiveAdminSnapshot } from "@/server/queries/live-admin";

export type PortalRecords = {
  users: User[];
  candidates: Candidate[];
  organisations: Organisation[];
  members: OrgMember[];
  jobs: Job[];
  applications: Application[];
  auditLogs: AuditLog[];
  supportIssues: SupportIssue[];
};

/** Existing portal session, after the required password change. */
export async function requirePortalReady() {
  const user = await requirePortalAdmin();
  if (user.mustChangePassword) redirect(PORTAL_PASSWORD);
  return user;
}

/** Portal lists read the live database in production and the local demo store otherwise. */
export async function portalRecords(): Promise<PortalRecords> {
  if (dataMode() === "supabase") {
    const snapshot = await loadLiveAdminSnapshot();
    return {
      users: snapshot.users,
      candidates: snapshot.candidates,
      organisations: snapshot.organisations,
      members: snapshot.members,
      jobs: snapshot.jobs,
      applications: snapshot.applications,
      auditLogs: snapshot.auditLogs,
      supportIssues: snapshot.supportIssues,
    };
  }
  const state = db();
  return {
    users: state.users,
    candidates: state.candidates,
    organisations: state.organisations,
    members: state.members,
    jobs: state.jobs,
    applications: state.applications,
    auditLogs: state.auditLogs,
    supportIssues: state.supportIssues ?? [],
  };
}
