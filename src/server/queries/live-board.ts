import "server-only";
import type { Application, Candidate, ClarificationRequest, Interview, Job } from "@/lib/domain/types";
import { getHiringRepo } from "@/server/db";

/** Jobs, applications and related rows for one live organisation. Empty lists are valid. */
export type HiringBoard = {
  jobs: Job[];
  applications: Application[];
  clarifications: ClarificationRequest[];
  interviews: Interview[];
  candidates: Candidate[];
};

export async function loadHiringBoard(orgId: string): Promise<HiringBoard> {
  const repo = getHiringRepo();
  const [jobs, applications, clarifications, interviews] = await Promise.all([
    repo.listJobs(orgId),
    repo.listApplications(orgId),
    repo.listClarifications(orgId),
    repo.listInterviews(orgId),
  ]);
  const candidateIds = [...new Set(applications.map((application) => application.candidateId))];
  const loaded = await Promise.all(candidateIds.map((id) => repo.getCandidate(id)));
  const candidates = loaded.filter((candidate): candidate is Candidate => candidate != null);
  return { jobs, applications, clarifications, interviews, candidates };
}
