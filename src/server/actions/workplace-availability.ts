"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import type { AvailabilityRequest, Employee } from "@/lib/domain/workforce";
import { sanitizeAvailability } from "@/lib/domain/time";
import { applyUnavailableDates, ownedEmployment, type UnavailableDateInput } from "@/server/services/unavailable-dates";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { ACTIVE_WORKPLACE_COOKIE, workplaceAvailabilityReady } from "@/lib/workforce/workplace-selection";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { notify } from "@/server/services/audit";
import { wf } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

function ownsEmployment(employee: Employee, userId: string, candidateId?: string): boolean {
  return employee.userId === userId || Boolean(candidateId && employee.candidateId === candidateId);
}

function pendingRequest(requests: AvailabilityRequest[], employmentId: string): AvailabilityRequest | undefined {
  return requests.find((request) => request.employmentId === employmentId && request.status === "pending");
}

export async function rememberActiveWorkplace(employmentId: string): Promise<ActionResult> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to choose a workplace.");
    const { listEmploymentsForUser } = await import("@/server/queries/workplace");
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    const employee = mine.find((item) => item.id === employmentId);
    if (!employee || !ownsEmployment(employee, session.user.id, session.user.candidateId)) {
      throw new UserFacingError("That workplace is not on your account.");
    }
    const jar = await cookies();
    jar.set(ACTIVE_WORKPLACE_COOKIE, employee.id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", httpOnly: true });
    return undefined;
  });
}

/** Saves a schedule onto one employment. Hiring availability and other employments are not written. */
export async function submitWorkplaceAvailability(input: {
  employmentId: string;
  availability: WeeklyAvailability;
  replace?: boolean;
}): Promise<ActionResult> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to save workplace availability.");
    const state = wf(db());
    const employee = (state.employees ?? []).find((item) => item.id === input.employmentId);
    // Blocked dates are saved separately and stay when the weekly schedule changes.
    const next = sanitizeAvailability(input.availability, { confirmations: [], exceptions: employee?.availability?.exceptions ?? [] });
    if (!next) throw new UserFacingError("Please check your availability times.");
    if (!employee || !ownsEmployment(employee, session.user.id, session.user.candidateId)) {
      throw new UserFacingError("That workplace is not on your account.");
    }
    if (employee.status === "ended" || employee.status === "inactive") {
      throw new UserFacingError("This employment is no longer active.");
    }
    if (workplaceAvailabilityReady(employee) && !input.replace) {
      throw new UserFacingError("This workplace already has a schedule. Confirm that you want to replace it.");
    }
    const at = new Date().toISOString();
    employee.availability = structuredClone(next);
    employee.availabilitySubmittedAt = at;
    employee.updatedAt = at;
    employee.version += 1;
    state.availabilityRequests ??= [];
    const open = pendingRequest(state.availabilityRequests, employee.id);
    if (open) {
      open.status = "completed";
      open.completedAt = at;
    }
    for (const note of state.notifications) {
      if (note.sourceKey === `availability:request:${employee.id}` || note.sourceKey === `availability:setup:${employee.id}`) {
        note.actionRequired = false;
      }
    }
    const org = state.organisations.find((item) => item.id === employee.orgId);
    notify({
      userId: session.user.id,
      kind: "employment",
      section: "my_job",
      title: "Availability submitted",
      body: `Your workplace availability has been shared with ${org?.name ?? "your employer"}. You can update it from this workplace at any time.`,
      href: `/candidate/employee?employment=${employee.id}&view=availability`,
      orgId: employee.orgId,
    });
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath(`/employer/employees/${employee.id}`);
    return undefined;
  });
}

export async function requestWorkplaceAvailability(employeeId: string): Promise<ActionResult<{ status: "pending" | "created" }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:view");
    const state = wf(db());
    const employee = (state.employees ?? []).find((item) => item.id === employeeId && item.orgId === ctx.org.id);
    if (!employee) throw new UserFacingError("Employee not found in this workplace.");
    state.availabilityRequests ??= [];
    const existing = pendingRequest(state.availabilityRequests, employee.id);
    if (existing) return { status: "pending" as const };
    const at = new Date().toISOString();
    state.availabilityRequests.unshift({
      id: newId("avr"),
      orgId: ctx.org.id,
      employmentId: employee.id,
      requestedBy: ctx.user.id,
      status: "pending",
      createdAt: at,
    });
    if (employee.userId) {
      notify({
        userId: employee.userId,
        kind: "employment",
        section: "my_job",
        title: "Availability request",
        body: `${ctx.org.name} has asked you to submit your availability for ${employee.roleTitle}. This is only for this workplace.`,
        href: `/candidate/employee?employment=${employee.id}&view=availability`,
        actionRequired: true,
        sourceKey: `availability:request:${employee.id}`,
        orgId: ctx.org.id,
      });
    }
    commit();
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath("/candidate/employee");
    revalidatePath("/candidate/notifications");
    return { status: "created" as const };
  });
}

/** Save the dates and hours this person can't work at one workplace. */
export async function saveUnavailableDates(input: { employmentId: string; entries: UnavailableDateInput[] }): Promise<ActionResult<{ count: number }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to save unavailable dates.");
    const employee = ownedEmployment(input.employmentId, session.user.id, session.user.candidateId);
    const today = new Date().toISOString().slice(0, 10);
    applyUnavailableDates(employee, input.entries, today);
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    return { count: (employee.availability?.exceptions ?? []).filter((x) => x.kind === "unavailable").length };
  });
}

/** Blocked dates for each of the signed-in person's workplaces. */
export async function myUnavailableDates(): Promise<
  ActionResult<{ employments: { employmentId: string; orgName: string; roleTitle: string; entries: UnavailableDateInput[] }[] }>
> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf(db());
    const today = new Date().toISOString().slice(0, 10);
    const employments = (state.employees ?? [])
      .filter((e) => (e.userId === session.user.id || (session.user.candidateId && e.candidateId === session.user.candidateId)) && e.status !== "ended" && e.status !== "inactive")
      .map((e) => ({
        employmentId: e.id,
        orgName: state.organisations.find((o) => o.id === e.orgId)?.name ?? "Employer",
        roleTitle: e.roleTitle,
        entries: (e.availability?.exceptions ?? [])
          .filter((x) => x.kind === "unavailable" && x.date >= today)
          .map((x) => ({ date: x.date, startMinutes: x.startsAtMinutes ?? null, endMinutes: x.endsAtMinutes ?? null, note: x.note })),
      }));
    return { employments };
  });
}
