/** Stable idempotency / source keys for workplace notification fan-out. */

export function swapSourceKey(swapId: string): string {
  return `swap:${swapId}`;
}

export function leaveSourceKey(leaveId: string): string {
  return `leave:${leaveId}`;
}

export function extraHoursSourceKey(requestId: string): string {
  return `extra_hours:${requestId}`;
}

export function attendanceCorrectionSourceKey(correctionId: string): string {
  return `attendance_correction:${correctionId}`;
}

export function accessReviewSourceKey(reviewId: string): string {
  return `access_review:${reviewId}`;
}

export function offboardingSourceKey(caseId: string): string {
  return `offboarding:${caseId}`;
}

export function timesheetSourceKey(timesheetId: string): string {
  return `timesheet:${timesheetId}`;
}

export function rosterPublishSourceKey(shiftId: string, revision: number): string {
  return `roster_publish:${shiftId}@r${revision}`;
}

export function interviewSourceKey(interviewId: string): string {
  return `interview:${interviewId}`;
}

export function offerSourceKey(offerId: string, revision: number): string {
  return `offer:${offerId}@r${revision}`;
}

export function payrollRunSourceKey(payRunId: string, event: string): string {
  return `payrun:${payRunId}:${event}`;
}

/** Per-recipient key from a shared event key. */
export function recipientIdempotencyKey(baseKey: string, userId: string): string {
  return `${baseKey}:u:${userId}`;
}
