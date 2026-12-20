import "server-only";
import type { Application, Candidate, ClarificationRequest, Interview, Job } from "@/lib/domain/types";
import { mapCandidateRow } from "@/lib/hiring/hiring-map";
import { dataMode, getHiringRepo, StorageError } from "@/server/db";
import { userClient } from "@/server/supabase/clients";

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
  let candidates: Candidate[] = [];
  if (candidateIds.length) {
    if (dataMode() === "demo") {
      const loaded = await Promise.all(candidateIds.map((id) => repo.getCandidate(id)));
      candidates = loaded.filter((candidate): candidate is Candidate => candidate != null);
    } else {
      const sb = await userClient();
      for (let i = 0; i < candidateIds.length; i += 80) {
        const chunk = candidateIds.slice(i, i + 80);
        const { data, error } = await sb.from("candidates").select("*").in("id", chunk);
        if (error) throw new StorageError(`Could not load candidates: ${error.message}`, "unavailable", { cause: error });
        candidates.push(...(data ?? []).map((row) => mapCandidateRow(row as Record<string, unknown>)));
      }
    }
  }
  return { jobs, applications, clarifications, interviews, candidates };
}
