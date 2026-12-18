import "server-only";
import type { InterviewSummary } from "@/lib/api/contracts";
import type { Interview, InterviewFormat, InterviewStatus } from "@/lib/domain/types";

const INTERVIEW_FORMAT_LABELS: Record<InterviewFormat, string> = { video: "Video call", phone: "Phone", onsite: "In person" };
const INTERVIEW_STATUS_LABELS: Record<InterviewStatus, string> = {
  proposed: "Proposed",
  confirmed: "Confirmed",
  reschedule_requested: "Reschedule requested",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function interviewSummary(i: Interview): InterviewSummary {
  return {
    id: i.id,
    scheduledAt: i.scheduledAt,
    timezone: i.timezone,
    durationMinutes: i.durationMinutes,
    format: i.format,
    formatLabel: INTERVIEW_FORMAT_LABELS[i.format],
    location: i.locationOrLink,
    status: i.status,
    statusLabel: INTERVIEW_STATUS_LABELS[i.status],
  };
}
