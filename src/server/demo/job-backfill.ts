import type { EmploymentType, Job } from "@/lib/domain/types";
import type { DemoState } from "./state";

type LegacyJob = Job & { employmentType?: EmploymentType };

/** Jobs saved before multi-select employment types only had `employmentType`. */
export function ensureJobEmploymentTypes(state: DemoState): DemoState {
  let changed = false;
  for (const job of state.jobs as LegacyJob[]) {
    if (job.employmentTypes?.length) continue;
    if (job.employmentType) {
      job.employmentTypes = [job.employmentType];
      delete job.employmentType;
      changed = true;
    } else {
      job.employmentTypes = ["part_time"];
      changed = true;
    }
  }
  if (changed) state.version = Math.max(state.version, 10);
  return state;
}

export function needsJobEmploymentTypes(jobs: Job[]): boolean {
  return jobs.some((j) => !(j as LegacyJob).employmentTypes?.length);
}
