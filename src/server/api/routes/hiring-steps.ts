import "server-only";
import { z } from "zod";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo, getWorkforceRepo } from "@/server/db";
import { loadCandidateApplicationRows } from "@/server/queries/hiring-data";
import { issueContract, issueOffer, respondOffer, signContract } from "@/server/actions/workforce";
import { ApiError, parseBody, unwrap } from "../http";
import { route } from "../router";

/** Offers and contracts in the app: the employer makes the offer and sends the contract; the applicant accepts and signs. */
async function offerState(orgId: string, applicationId: string, serverAccess = false) {
  // Applicants can't read offers with their own access; the caller has checked the application is theirs.
  const repo = serverAccess && dataMode() !== "demo" ? (await import("@/server/db/supabase-workforce-repo")).createSupabaseWorkforceRepo({ useServiceRole: true }) : getWorkforceRepo();
  const offers = (await repo.listOffers(orgId, { applicationId })).sort((a, b) => b.revision - a.revision);
  const offer = offers[0];
  if (!offer) return null;
  const contract = (await repo.listContracts(orgId, { offerId: offer.id })).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return {
    offerId: offer.id,
    revision: offer.revision,
    status: offer.status,
    roleTitle: offer.roleTitle,
    workplaceLabel: offer.workplaceLabel,
    startDate: offer.startDate,
    hoursPerWeek: offer.hoursPerWeek,
    payRateCents: offer.payRateCents ?? null,
    contract: contract ? { contractId: contract.id, status: contract.status, content: contract.content } : null,
  };
}

export const hiringStepRoutes = [
  // Employer
  route("GET", "/employer/applications/:id/offer", async (c) => {
    const ctx = await requireEmployer("applications:view");
    return { offer: await offerState(ctx.org.id, c.params.id!) };
  }),
  route("POST", "/employer/applications/:id/offer", async (c) => {
    const body = await parseBody(c.req, z.object({ payRateCents: z.number().int().min(100).max(100_000), startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }));
    return unwrap(await issueOffer(c.params.id!, body.payRateCents, body.startDate));
  }),
  route("POST", "/employer/offers/:id/contract", async (c) => unwrap(await issueContract(c.params.id!))),
  // Applicant
  route("GET", "/candidate/offers", async () => {
    const session = await getSessionUser();
    if (!session?.user.candidateId) throw new ApiError(401, "unauthenticated", "Sign in required.");
    const candidate = await getHiringRepo().getCandidate(session.user.candidateId);
    if (!candidate) throw new ApiError(401, "unauthenticated", "Sign in required.");
    const rows = await loadCandidateApplicationRows(candidate);
    const out = [];
    // These are the applicant's own applications; the job's organisation is read with server access (applicants can't read the jobs table).
    const jobs = dataMode() === "demo" ? getHiringRepo() : (await import("@/server/db/supabase-hiring-repo")).createSupabaseHiringRepo({ useServiceRole: true });
    for (const a of rows) {
      const job = await jobs.getJobById(a.jobId);
      if (!job) continue;
      const o = await offerState(job.orgId, a.id, true);
      if (o) out.push({ applicationId: a.id, orgName: a.orgName, jobTitle: a.jobTitle, ...o });
    }
    return { offers: out };
  }),
  route("POST", "/candidate/offers/:id/respond", async (c) => {
    const body = await parseBody(c.req, z.object({ revision: z.number().int().min(1), accept: z.boolean() }));
    unwrap(await respondOffer(c.params.id!, body.revision, body.accept));
    return { ok: true };
  }),
  route("POST", "/candidate/contracts/:id/sign", async (c) => {
    const body = await parseBody(c.req, z.object({ typedName: z.string().trim().min(2).max(120), consent: z.literal(true) }));
    unwrap(await signContract(c.params.id!, body.typedName, body.consent));
    return { ok: true };
  }),
];
