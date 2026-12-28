import "server-only";
import type { ClarificationRequest, Notification } from "@/lib/domain/types";
import { EMPLOYMENT_TYPE_LABELS } from "@/lib/domain/labels";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { candidateInvitationProps, effectiveInvitationStatus } from "@/server/services/employment-invitations";
import { listNotificationsForUser } from "@/server/queries/workplace";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { StorageError } from "@/server/db";

export type CandidateInvitationCard = ReturnType<typeof candidateInvitationProps>[number];

export type CandidateMessagesExtras = {
  clarifications: ClarificationRequest[];
  invitations: CandidateInvitationCard[];
  notifications: Notification[];
  orgName: (orgId: string) => string;
  jobTitle: (jobId: string) => string;
};

/**
 * Clarifications, company invitations, and in-app updates for the candidate
 * messages page. Demo uses the in-memory store; supabase loads via RLS
 * (empty lists when nothing matches — never throws into a crash for empty data).
 */
export async function loadCandidateMessagesExtras(
  userId: string,
  candidateId: string | undefined,
): Promise<CandidateMessagesExtras> {
  if (!candidateId) {
    return {
      clarifications: [],
      invitations: [],
      notifications: await safeNotifications(userId),
      orgName: () => "Employer",
      jobTitle: () => "Role",
    };
  }

  if (dataMode() === "demo") {
    const state = db();
    const clarifications = state.clarifications
      .filter((c) => c.candidateId === candidateId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return {
      clarifications,
      invitations: candidateInvitationProps(state, candidateId),
      notifications: state.notifications.filter((n) => n.userId === userId).slice(0, 15),
      orgName: (id) => state.organisations.find((o) => o.id === id)?.name ?? "Employer",
      jobTitle: (id) => state.jobs.find((j) => j.id === id)?.title ?? "Role",
    };
  }

  const [clarifications, invitations, notifications, nameMaps] = await Promise.all([
    loadClarificationsSupabase(candidateId),
    loadInvitationsSupabase(candidateId),
    safeNotifications(userId),
    loadOrgJobNames(candidateId),
  ]);

  return {
    clarifications,
    invitations,
    notifications: notifications.slice(0, 15),
    orgName: (id) => nameMaps.orgs.get(id) ?? "Employer",
    jobTitle: (id) => nameMaps.jobs.get(id) ?? "Role",
  };
}

async function safeNotifications(userId: string): Promise<Notification[]> {
  try {
    return await listNotificationsForUser(userId);
  } catch {
    return [];
  }
}

async function loadClarificationsSupabase(candidateId: string): Promise<ClarificationRequest[]> {
  try {
    const sb = await userClient();
    const { data, error } = await sb
      .from("clarification_requests")
      .select(
        "id, org_id, job_id, application_id, candidate_id, requirement_id, attribute, question, reason, answer_type, options, slot, status, created_by, created_by_autopilot, due_at, reminders_sent, last_reminder_at, response, outcome_change, created_at",
      )
      .eq("candidate_id", candidateId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new StorageError(`Failed to load clarifications: ${error.message}`, "unavailable");
    return (data ?? []).map((row) => ({
      id: String(row.id),
      orgId: String(row.org_id),
      jobId: String(row.job_id),
      applicationId: String(row.application_id),
      candidateId: String(row.candidate_id),
      requirementId: String(row.requirement_id),
      attribute: String(row.attribute) as ClarificationRequest["attribute"],
      question: String(row.question),
      reason: String(row.reason),
      answerType: row.answer_type as ClarificationRequest["answerType"],
      options: (row.options as string[] | null) ?? undefined,
      slot: (row.slot as ClarificationRequest["slot"]) ?? undefined,
      status: row.status as ClarificationRequest["status"],
      createdBy: row.created_by ? String(row.created_by) : "autopilot",
      dueAt: String(row.due_at),
      remindersSent: Number(row.reminders_sent ?? 0),
      lastReminderAt: row.last_reminder_at ? String(row.last_reminder_at) : undefined,
      response: (row.response as ClarificationRequest["response"]) ?? undefined,
      outcomeChange: (row.outcome_change as ClarificationRequest["outcomeChange"]) ?? undefined,
      createdAt: String(row.created_at),
    }));
  } catch (err) {
    console.error("[candidate-messages] clarifications", err);
    return [];
  }
}

async function loadInvitationsSupabase(candidateId: string): Promise<CandidateInvitationCard[]> {
  try {
    const sb = await userClient();
    const { data, error } = await sb
      .from("employment_invitations")
      .select("id, org_id, candidate_id, job_id, role_title, message, status, expires_at, created_at")
      .eq("candidate_id", candidateId)
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) throw new StorageError(`Failed to load invitations: ${error.message}`, "unavailable");
    if (!data?.length) return [];

    const orgIds = [...new Set(data.map((r) => String(r.org_id)))];
    const jobIds = [...new Set(data.map((r) => r.job_id).filter(Boolean).map(String))];
    const names = serviceClient();
    const [{ data: orgs }, { data: jobs }] = await Promise.all([
      names.from("organisations").select("id, name").in("id", orgIds),
      jobIds.length ? names.from("jobs").select("id, title, employment_types").in("id", jobIds) : Promise.resolve({ data: [] as { id: string; title: string; employment_types?: string[] }[] }),
    ]);
    const orgName = new Map((orgs ?? []).map((o) => [String(o.id), String(o.name)]));
    const jobById = new Map(
      (jobs ?? []).map((j) => [
        String(j.id),
        {
          title: String(j.title),
          employmentTypes: (j.employment_types as string[] | undefined) ?? [],
        },
      ]),
    );

    return data.map((inv) => {
      const job = inv.job_id ? jobById.get(String(inv.job_id)) : undefined;
      const status = effectiveInvitationStatus({
        id: String(inv.id),
        orgId: String(inv.org_id),
        candidateId: String(inv.candidate_id),
        jobId: inv.job_id ? String(inv.job_id) : undefined,
        roleTitle: String(inv.role_title),
        message: String(inv.message ?? ""),
        status: inv.status as "pending" | "accepted" | "declined" | "expired" | "withdrawn",
        sentBy: "",
        expiresAt: String(inv.expires_at),
        createdAt: String(inv.created_at),
        version: 1,
      });
      return {
        id: String(inv.id),
        companyName: orgName.get(String(inv.org_id)) ?? "Company",
        roleTitle: String(inv.role_title),
        jobTitle: job?.title,
        employmentTypesLabel: job?.employmentTypes.length
          ? job.employmentTypes.map((t) => EMPLOYMENT_TYPE_LABELS[t as keyof typeof EMPLOYMENT_TYPE_LABELS] ?? t).join(", ")
          : undefined,
        message: String(inv.message ?? ""),
        createdAtLabel: String(inv.created_at).slice(0, 10),
        expiresAtLabel: inv.expires_at ? String(inv.expires_at).slice(0, 10) : undefined,
        status,
      };
    });
  } catch (err) {
    console.error("[candidate-messages] invitations", err);
    return [];
  }
}

async function loadOrgJobNames(candidateId: string): Promise<{ orgs: Map<string, string>; jobs: Map<string, string> }> {
  try {
    const sb = await userClient();
    const [{ data: apps }, { data: clarifications }] = await Promise.all([
      sb.from("applications").select("org_id, job_id").eq("candidate_id", candidateId),
      sb.from("clarification_requests").select("org_id, job_id").eq("candidate_id", candidateId),
    ]);
    const orgIds = [...new Set([...(apps ?? []), ...(clarifications ?? [])].map((row) => String(row.org_id)).filter(Boolean))];
    const jobIds = [...new Set([...(apps ?? []), ...(clarifications ?? [])].map((row) => String(row.job_id)).filter(Boolean))];
    if (!orgIds.length && !jobIds.length) return { orgs: new Map(), jobs: new Map() };
    const names = serviceClient();
    const [{ data: orgs }, { data: jobs }] = await Promise.all([
      orgIds.length ? names.from("organisations").select("id, name").in("id", orgIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
      jobIds.length ? names.from("jobs").select("id, title").in("id", jobIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    ]);
    return {
      orgs: new Map((orgs ?? []).map((o) => [String(o.id), String(o.name)])),
      jobs: new Map((jobs ?? []).map((j) => [String(j.id), String(j.title)])),
    };
  } catch {
    return { orgs: new Map(), jobs: new Map() };
  }
}
