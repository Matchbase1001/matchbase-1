/** Move an assignment with its shift. A full-shift assignment takes the new window. A partial one keeps the same offset from the shift start. */
export function shiftedAssignmentWindow(
  assignment: { startsAt: string; endsAt: string },
  previousShift: { startsAt: string; endsAt: string },
  nextShift: { startsAt: string; endsAt: string },
): { startsAt: string; endsAt: string } {
  if (assignment.startsAt === previousShift.startsAt && assignment.endsAt === previousShift.endsAt) {
    return { startsAt: nextShift.startsAt, endsAt: nextShift.endsAt };
  }
  const delta = new Date(nextShift.startsAt).getTime() - new Date(previousShift.startsAt).getTime();
  return {
    startsAt: new Date(new Date(assignment.startsAt).getTime() + delta).toISOString(),
    endsAt: new Date(new Date(assignment.endsAt).getTime() + delta).toISOString(),
  };
}

/** True when the whole assignment sits inside the demand, including equal ends. */
export function assignmentInsideDemand(
  assignment: { startsAt: string; endsAt: string },
  demand: { startsAt: string; endsAt: string },
): boolean {
  const start = new Date(assignment.startsAt).getTime();
  const end = new Date(assignment.endsAt).getTime();
  const demandStart = new Date(demand.startsAt).getTime();
  const demandEnd = new Date(demand.endsAt).getTime();
  return start >= demandStart && end <= demandEnd && end > start;
}
