import "server-only";
import type { Application, AuditLog, Candidate, Job, OrgMember, Organisation, Subscription, SupportIssue, User } from "@/lib/domain/types";
import { mapApplicationRow, mapCandidateRow, mapJobRow } from "@/lib/hiring/hiring-map";
import { acceptedPlatformRole } from "@/server/auth/supabase-oauth";
import { mapMember } from "@/server/auth/supabase-context";
import { StorageError } from "@/server/db/errors";
import { listLiveOrganisations } from "@/server/queries/live-org";
import { serviceClient } from "@/server/supabase/clients";

export type LiveAdminSnapshot = {
  organisations: Organisation[];
  members: OrgMember[];
  users: User[];
  jobs: Job[];
  applications: Application[];
  candidates: Candidate[];
  subscriptions: Subscription[];
  auditLogs: AuditLog[];
  dataAccessLogs: { purpose: string; at: string }[];
  supportIssues: SupportIssue[];
};

function fail(what: string, error: { message: string }): never {
  throw new StorageError(`Could not load ${what}: ${error.message}`, "unavailable");
}

function mapProfile(row: Record<string, unknown>, candidateId?: string): User {
  const email = String(row.email ?? "");
  const role = acceptedPlatformRole(email, row.platform_role ? String(row.platform_role) : undefined);
  return {
    id: String(row.id),
    email,
    name: String(row.name ?? ""),
    platformRole: role,
    mustChangePassword: Boolean(row.must_change_password),
    candidateId,
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    isDemo: Boolean(row.is_demo),
  };
}

export async function loadLiveAdminSnapshot(): Promise<LiveAdminSnapshot> {
  const sb = serviceClient();
  const organisations = await listLiveOrganisations();
  const [
    { data: memberRows, error: memberError },
    { data: profileRows, error: profileError },
    { data: jobRows, error: jobError },
    { data: appRows, error: appError },
    { data: candidateRows, error: candidateError },
    { data: subRows, error: subError },
    { data: auditRows, error: auditError },
    { data: accessRows, error: accessError },
    { data: issueRows, error: issueError },
  ] = await Promise.all([
    sb.from("org_members").select("*"),
    sb.from("profiles").select("id, email, name, platform_role, is_demo, created_at, must_change_password"),
    sb.from("jobs").select("*"),
    sb.from("applications").select("*"),
    sb.from("candidates").select("*"),
    sb.from("subscriptions").select("*"),
    sb.from("audit_logs").select("id, org_id, actor_id, action, target_type, target_id, detail, at").order("at", { ascending: false }).limit(500),
    sb.from("data_access_logs").select("purpose, at"),
    sb.from("support_issues").select("id, org_id, subject, status, kind, created_at"),
  ]);
  if (memberError) fail("members", memberError);
  if (profileError) fail("profiles", profileError);
  if (jobError) fail("jobs", jobError);
  if (appError) fail("applications", appError);
  if (candidateError) fail("candidates", candidateError);
  if (subError) fail("subscriptions", subError);
  if (auditError) fail("audit logs", auditError);
  if (accessError) fail("data access logs", accessError);
  if (issueError) fail("support issues", issueError);

  const candidates = (candidateRows ?? []).map((row) => mapCandidateRow(row as Record<string, unknown>));
  const candidateByUser = new Map(candidates.filter((candidate) => candidate.userId).map((candidate) => [candidate.userId!, candidate.id]));

  return {
    organisations,
    members: (memberRows ?? []).map((row) => mapMember(row as Record<string, unknown>)),
    users: (profileRows ?? []).map((row) => {
      const profile = row as Record<string, unknown>;
      return mapProfile(profile, candidateByUser.get(String(profile.id)));
    }),
    jobs: (jobRows ?? []).map((row) => mapJobRow(row as Record<string, unknown>)),
    applications: (appRows ?? []).map((row) => mapApplicationRow(row as Record<string, unknown>)),
    candidates,
    subscriptions: (subRows ?? []).map((row) => {
      const sub = row as Record<string, unknown>;
      return {
        id: String(sub.id),
        orgId: String(sub.org_id),
        planId: (sub.plan_id as Subscription["planId"]) ?? "free",
        status: (sub.status as Subscription["status"]) ?? "active",
        provider: (sub.provider as Subscription["provider"]) ?? "mock",
      } as Subscription;
    }),
    auditLogs: (auditRows ?? []).map((row) => {
      const log = row as Record<string, unknown>;
      return {
        id: String(log.id),
        orgId: log.org_id ? String(log.org_id) : undefined,
        actorId: log.actor_id ? String(log.actor_id) : "system",
        action: String(log.action),
        targetType: String(log.target_type),
        targetId: String(log.target_id),
        detail: log.detail ? String(log.detail) : undefined,
        at: String(log.at),
      };
    }),
    dataAccessLogs: (accessRows ?? []).map((row) => {
      const log = row as { purpose: string; at: string };
      return { purpose: log.purpose, at: log.at };
    }),
    supportIssues: (issueRows ?? []).map((row) => {
      const issue = row as Record<string, unknown>;
      return {
        id: String(issue.id),
        orgId: issue.org_id ? String(issue.org_id) : undefined,
        subject: String(issue.subject ?? ""),
        status: issue.status === "resolved" ? "resolved" : "open",
        kind: issue.kind === "abuse_report" ? "abuse_report" : "support",
        createdAt: String(issue.created_at ?? new Date(0).toISOString()),
      };
    }),
  };
}

export async function loadLiveCandidate(candidateId: string): Promise<Candidate | null> {
  const { data, error } = await serviceClient().from("candidates").select("*").eq("id", candidateId).maybeSingle();
  if (error) fail("candidate", error);
  return data ? mapCandidateRow(data as Record<string, unknown>) : null;
}

export async function listLiveCandidates(): Promise<Candidate[]> {
  const { data, error } = await serviceClient().from("candidates").select("*");
  if (error) fail("candidates", error);
  return (data ?? []).map((row) => mapCandidateRow(row as Record<string, unknown>));
}

export async function saveLiveCandidate(candidate: Candidate): Promise<void> {
  const { candidateToRow } = await import("@/lib/hiring/hiring-map");
  const { error } = await serviceClient().from("candidates").upsert(candidateToRow(candidate), { onConflict: "id" });
  if (error) throw new StorageError(`Could not save candidate: ${error.message}`, "unavailable", { cause: error });
}

export async function loadLiveJob(jobId: string): Promise<Job | null> {
  const { data, error } = await serviceClient().from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (error) fail("job", error);
  return data ? mapJobRow(data as Record<string, unknown>) : null;
}

export async function saveLiveJobStatus(job: Pick<Job, "id" | "status" | "marketplaceVisible" | "updatedAt">): Promise<void> {
  const { error } = await serviceClient()
    .from("jobs")
    .update({ status: job.status, marketplace_visible: job.marketplaceVisible, updated_at: job.updatedAt })
    .eq("id", job.id);
  if (error) throw new StorageError(`Could not save job: ${error.message}`, "unavailable", { cause: error });
}
