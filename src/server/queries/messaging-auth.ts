import "server-only";
import type { Application, Candidate, Job, Organisation } from "@/lib/domain/types";
import type { TeamAuthSnapshot } from "@/lib/chat/team-auth";
import { dataMode, getWorkforceRepo, StorageError } from "@/server/db";
import { db } from "@/server/demo/store";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { authSnapshotFromDemo } from "@/server/services/team-chat";
import { wf } from "@/server/services/workforce";
import { requestCache } from "@/server/request-cache";

export type HiringChatContext = {
  candidate: Pick<Candidate, "id" | "userId" | "preferredName" | "fullName" | "photo">;
  org: Pick<Organisation, "id" | "name">;
  application: Pick<Application, "id" | "jobId" | "orgId" | "candidateId" | "updatedAt">;
  job: Pick<Job, "id" | "title" | "orgId" | "hiringManagerId" | "location"> | null;
  orgMemberUserIds: string[];
};

/** Latest application linking this org + candidate (hiring chat scope). */
export async function loadLatestApplication(
  orgId: string,
  candidateId: string,
): Promise<HiringChatContext["application"] | null> {
  if (dataMode() === "demo") {
    return (
      db()
        .applications.filter((a) => a.orgId === orgId && a.candidateId === candidateId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null
    );
  }

  const sb = await userClient();
  const { data, error } = await sb
    .from("applications")
    .select("id, job_id, org_id, candidate_id, updated_at")
    .eq("org_id", orgId)
    .eq("candidate_id", candidateId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new StorageError(`Failed to load application: ${error.message}`, "unavailable");
  if (!data) return null;
  return {
    id: String(data.id),
    jobId: String(data.job_id),
    orgId: String(data.org_id),
    candidateId: String(data.candidate_id),
    updatedAt: String(data.updated_at),
  };
}

export const loadHiringChatContext = requestCache(async (orgId: string, candidateId: string): Promise<HiringChatContext | null> => {
  const application = await loadLatestApplication(orgId, candidateId);
  if (!application) return null;

  if (dataMode() === "demo") {
    const state = db();
    const candidate = state.candidates.find((c) => c.id === candidateId);
    const org = state.organisations.find((o) => o.id === orgId);
    if (!candidate || !org) return null;
    const job = state.jobs.find((j) => j.id === application.jobId) ?? null;
    return {
      candidate: {
        id: candidate.id,
        userId: candidate.userId,
        preferredName: candidate.preferredName,
        fullName: candidate.fullName,
        photo: candidate.photo,
      },
      org: { id: org.id, name: org.name },
      application,
      job: job
        ? {
            id: job.id,
            title: job.title,
            orgId: job.orgId,
            hiringManagerId: job.hiringManagerId,
            location: job.location,
          }
        : null,
      orgMemberUserIds: state.members.filter((m) => m.orgId === orgId).map((m) => m.userId),
    };
  }

  const sb = await userClient();
  const [{ data: cand, error: candErr }, { data: org, error: orgErr }, { data: job, error: jobErr }, { data: members, error: memErr }] =
    await Promise.all([
      sb
        .from("candidates")
        .select("id, user_id, preferred_name, full_name")
        .eq("id", candidateId)
        .maybeSingle(),
      sb.from("organisations").select("id, name").eq("id", orgId).maybeSingle(),
      sb
        .from("jobs")
        .select("id, title, org_id, hiring_manager_id, location")
        .eq("id", application.jobId)
        .maybeSingle(),
      sb.from("org_members").select("user_id").eq("org_id", orgId),
    ]);
  if (candErr || orgErr || jobErr || memErr) {
    throw new StorageError(
      `Failed to load hiring chat context: ${(candErr ?? orgErr ?? jobErr ?? memErr)?.message}`,
      "unavailable",
    );
  }
  if (!cand || !org) return null;
  return {
    candidate: {
      id: String(cand.id),
      userId: cand.user_id ? String(cand.user_id) : undefined,
      preferredName: String(cand.preferred_name ?? ""),
      fullName: String(cand.full_name ?? ""),
    },
    org: { id: String(org.id), name: String(org.name) },
    application,
    job: job
      ? {
          id: String(job.id),
          title: String(job.title),
          orgId: String(job.org_id),
          hiringManagerId: job.hiring_manager_id ? String(job.hiring_manager_id) : undefined,
          location: job.location as Job["location"],
        }
      : null,
    orgMemberUserIds: (members ?? []).map((m) => String(m.user_id)),
  };
});

/** Team-chat auth snapshot from the active data mode. */
export const loadTeamAuthSnapshot = requestCache(async (orgId?: string): Promise<TeamAuthSnapshot> => {
  if (dataMode() === "demo") {
    return authSnapshotFromDemo(wf(db()));
  }

  let sb = await userClient();
  let repo = getWorkforceRepo();
  // Staff can't read their teammates' records with their own access, so for one organisation
  // that they belong to (as staff or a manager), read the team with server access.
  if (orgId) {
    const { getSessionUser } = await import("@/server/auth/session");
    const me = (await getSessionUser())?.user.id;
    if (me) {
      const svc = serviceClient();
      const [emp, mem] = await Promise.all([
        svc.from("employees").select("id").eq("org_id", orgId).eq("user_id", me).in("status", ["active", "onboarding"]).limit(1),
        svc.from("org_members").select("user_id").eq("org_id", orgId).eq("user_id", me).limit(1),
      ]);
      if ((emp.data ?? []).length || (mem.data ?? []).length) {
        sb = svc;
        const { createSupabaseWorkforceRepo } = await import("@/server/db/supabase-workforce-repo");
        repo = createSupabaseWorkforceRepo({ useServiceRole: true });
      }
    }
  }

  const memberQuery = sb.from("org_members").select("org_id, user_id");
  const { data: members, error: memErr } = orgId ? await memberQuery.eq("org_id", orgId) : await memberQuery;
  if (memErr) throw new StorageError(`Failed to load org members: ${memErr.message}`, "unavailable");

  const employeeRows = orgId
    ? await repo.listEmployees(orgId)
    : (
        await Promise.all(
          [...new Set((members ?? []).map((m) => String(m.org_id)))].map((id) => repo.listEmployees(id)),
        )
      ).flat();

  const userIds = new Set<string>();
  for (const m of members ?? []) userIds.add(String(m.user_id));
  for (const e of employeeRows) if (e.userId) userIds.add(e.userId);

  const users: TeamAuthSnapshot["users"] = [];
  if (userIds.size) {
    const { data: profiles, error: profErr } = await sb
      .from("profiles")
      .select("id, name")
      .in("id", [...userIds]);
    if (profErr) throw new StorageError(`Failed to load profiles: ${profErr.message}`, "unavailable");
    for (const p of profiles ?? []) users.push({ id: String(p.id), name: String(p.name) });
  }

  return {
    members: (members ?? []).map((m) => ({ orgId: String(m.org_id), userId: String(m.user_id) })),
    employees: employeeRows.map((e) => ({
      id: e.id,
      orgId: e.orgId,
      userId: e.userId,
      status: e.status,
      workplaceIds: e.workplaceIds,
      fullName: e.fullName,
      roleTitle: e.roleTitle,
    })),
    users,
  };
});

export async function loadOrgWorkplaces(
  orgId: string,
): Promise<{ id: string; label: string }[]> {
  if (dataMode() === "demo") {
    const org = db().organisations.find((o) => o.id === orgId);
    return (org?.workplaces ?? []).map((w) => ({ id: w.id, label: w.label }));
  }
  const sb = await userClient();
  const { data, error } = await sb.from("org_workplaces").select("id, label, location, timezone, industry").eq("org_id", orgId);
  if (error) {
    // Some schemas embed workplaces on organisations; fall back empty rather than invent.
    const { data: org } = await sb.from("organisations").select("workplaces").eq("id", orgId).maybeSingle();
    if (Array.isArray(org?.workplaces)) {
      return (org.workplaces as { id?: string; label?: string }[])
        .filter((w) => w.id && w.label)
        .map((w) => ({ id: String(w.id), label: String(w.label) }));
    }
    throw new StorageError(`Failed to load workplaces: ${error.message}`, "unavailable");
  }
  return (data ?? []).map((w) => ({ id: String(w.id), label: String(w.label) }));
}

export async function loadOrgName(orgId: string): Promise<string> {
  if (dataMode() === "demo") {
    return db().organisations.find((o) => o.id === orgId)?.name ?? "Employer";
  }
  const sb = await userClient();
  const { data, error } = await sb.from("organisations").select("name").eq("id", orgId).maybeSingle();
  if (error) throw new StorageError(`Failed to load organisation: ${error.message}`, "unavailable");
  return data?.name ? String(data.name) : "Employer";
}
