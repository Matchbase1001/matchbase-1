export const FREE_INTERVIEW_PRACTICES_PER_DAY = 3;

/** Australia-local calendar day, used as the interview-practice quota boundary. */
export function australiaDay(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function remainingFreePractices(used: number): number {
  return Math.max(0, FREE_INTERVIEW_PRACTICES_PER_DAY - used);
}
