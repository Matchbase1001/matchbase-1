import { brand } from "@/config/brand";
import { getSessionUser } from "@/server/auth/session";
import { loadSupabaseCandidate } from "@/server/auth/supabase-context";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";

/**
 * Candidate data export. Includes everything the candidate provided and the
 * status of their applications. Employers' internal notes are excluded: they
 * are held on the employer's behalf and requested from that employer.
 */
export async function GET() {
  const session = await getSessionUser();
  if (!session) return new Response("Unauthorised", { status: 401 });
  if (dataMode() === "supabase") {
    const candidate = await loadSupabaseCandidate(session.user.id, session.user.candidateId);
    if (!candidate) return new Response("Forbidden", { status: 403 });
    const { loadCandidateApplicationRows } = await import("@/server/queries/hiring-data");
    const { getHiringRepo } = await import("@/server/db");
    const { listNotificationsForUser } = await import("@/server/queries/workplace");
    const { serviceClient, userClient } = await import("@/server/supabase/clients");
    const applications = await loadCandidateApplicationRows(candidate);
    const invitations = await getHiringRepo().listInvitations({ candidateId: candidate.id });
    const sb = await userClient();
    const { data: clarifications } = await sb.from("clarification_requests").select("*").eq("candidate_id", candidate.id);
    const { data: accessLog } = await serviceClient().from("data_access_logs").select("org_id, purpose, at").eq("candidate_id", candidate.id);
    const notifications = await listNotificationsForUser(session.user.id);
    const data = {
      exportedAt: new Date().toISOString(),
      account: { email: session.user.email, name: session.user.name, createdAt: session.user.createdAt },
      profile: candidate,
      applications,
      clarifications: clarifications ?? [],
      invitations,
      accessLog: accessLog ?? [],
      notifications,
    };
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-data-${new Date().toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const state = db();
  const candidate = state.candidates.find((c) => c.id === session.user.candidateId);
  if (!candidate) return new Response("Forbidden", { status: 403 });

  const orgName = (id: string) => state.organisations.find((o) => o.id === id)?.name;
  const data = {
    exportedAt: new Date().toISOString(),
    account: { email: session.user.email, name: session.user.name, createdAt: session.user.createdAt },
    profile: candidate,
    applications: state.applications
      .filter((a) => a.candidateId === candidate.id)
      .map((a) => ({
        id: a.id,
        employer: orgName(a.orgId),
        job: state.jobs.find((j) => j.id === a.jobId)?.title,
        appliedAt: a.appliedAt,
        status: a.stage,
        statusHistory: a.stageHistory.map((h) => ({ to: h.to, at: h.at })),
        informationProvided: a.facts,
        answers: a.answers,
        documents: a.documents.map((d) => ({ fileName: d.fileName, uploadedAt: d.uploadedAt })),
      })),
    clarifications: state.clarifications
      .filter((c) => c.candidateId === candidate.id)
      .map((c) => ({ employer: orgName(c.orgId), question: c.question, status: c.status, askedAt: c.createdAt, response: c.response })),
    invitations: state.candidateInvitations
      .filter((i) => i.candidateId === candidate.id)
      .map((i) => ({ employer: orgName(i.orgId), message: i.message, status: i.status, sentAt: i.sentAt, yourReply: i.candidateMessage })),
    accessLog: state.dataAccessLogs.filter((l) => l.candidateId === candidate.id).map((l) => ({ employer: orgName(l.orgId), purpose: l.purpose, at: l.at })),
    notifications: state.notifications.filter((n) => n.userId === session.user.id),
  };
  audit({ actorId: session.user.id, action: "candidate.data_exported", targetType: "candidate", targetId: candidate.id });
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-data-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
