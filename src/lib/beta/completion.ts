import { WEEKDAYS, type Candidate, type WeeklyAvailability } from "@/lib/domain/types";

export type Completion = "not_started" | "in_progress" | "completed";

export const COMPLETION_LABEL: Record<Completion, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
};

/** Profile sections a candidate can fill after applying. Completed needs more than one saved section. */
export function profileCompletion(candidate: Pick<Candidate, "headline" | "summary" | "skills" | "experience" | "qualifications" | "education">): Completion {
  const filled = [
    Boolean(candidate.headline.trim() || candidate.summary.trim()),
    candidate.skills.length > 0,
    candidate.experience.length > 0,
    (candidate.qualifications?.length ?? 0) > 0 || (candidate.education?.length ?? 0) > 0,
  ].filter(Boolean).length;
  if (filled === 0) return "not_started";
  if (filled === 1) return "in_progress";
  return "completed";
}

/** Availability is completed once the candidate has saved at least one available day. */
export function availabilityCompletion(availability: WeeklyAvailability): Completion {
  const available = WEEKDAYS.filter((day) => availability.days[day].status === "available").length;
  if (available === 0) return "not_started";
  return "completed";
}
