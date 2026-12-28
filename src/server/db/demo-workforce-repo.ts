import "server-only";
import type { ScheduledWorkforceJob } from "@/lib/domain/workforce";
import { commit, db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { StorageError } from "./errors";
import type {
  ListAttendanceCorrectionsOpts,
  ListExtraHoursRequestsOpts,
  ListOffboardingCasesOpts,
  ListShiftSwapRequestsOpts,
  WorkforceRepo,
} from "./workforce-repo";

function jobDueAt(job: ScheduledWorkforceJob): number {
  return new Date(job.nextAttemptAt ?? job.runAfter).getTime();
}

function assertVersion(actual: number, expected: number | undefined, label: string) {
  if (expected !== undefined && actual !== expected) {
    throw new StorageError(`${label} changed since you loaded it (version conflict).`, "conflict");
  }
}

function statusMatches(
  status: string,
  filter:
    | ListOffboardingCasesOpts["status"]
    | ListAttendanceCorrectionsOpts["status"]
    | ListShiftSwapRequestsOpts["status"]
    | ListExtraHoursRequestsOpts["status"],
): boolean {
  if (!filter) return true;
  if (Array.isArray(filter)) return filter.includes(status as never);
  return status === filter;
}

export function createDemoWorkforceRepo(): WorkforceRepo {
  return {
    async listEmployees(orgId) {
      const state = wf();
      return (state.employees ?? []).filter((e) => e.orgId === orgId);
    },

    async getEmployee(orgId, employeeId) {
      const state = wf();
      return (state.employees ?? []).find((e) => e.id === employeeId && e.orgId === orgId) ?? null;
    },

    async upsertEmployee(employee, opts) {
      const state = wf();
      state.employees ??= [];
      const idx = state.employees.findIndex((e) => e.id === employee.id && e.orgId === employee.orgId);
      if (idx >= 0) {
        assertVersion(state.employees[idx]!.version, opts?.expectedVersion, "Employee");
        state.employees[idx] = employee;
      } else {
        state.employees.unshift(employee);
      }
      commit();
      return employee;
    },

    async listActiveEmployeesForPayroll(orgId) {
      const state = wf();
      // Include active staff plus ended employees that still have an endDate
      // (callers apply period filters for partial-period / termination weeks).
      return (state.employees ?? []).filter(
        (e) => e.orgId === orgId && (e.status === "active" || (e.status === "ended" && !!e.endDate)),
      );
    },

    async listShiftDemands(orgId, opts) {
      const state = wf();
      return (state.shiftDemands ?? []).filter((d) => {
        if (d.orgId !== orgId) return false;
        if (opts?.workplaceId && d.workplaceId !== opts.workplaceId) return false;
        if (opts?.from && d.startsAt.slice(0, 10) < opts.from) return false;
        if (opts?.to && d.startsAt.slice(0, 10) > opts.to) return false;
        return true;
      });
    },

    async getShiftDemand(orgId, id) {
      const state = wf();
      return (state.shiftDemands ?? []).find((d) => d.id === id && d.orgId === orgId) ?? null;
    },

    async upsertShiftDemand(demand, opts) {
      const state = wf();
      state.shiftDemands ??= [];
      const idx = state.shiftDemands.findIndex((d) => d.id === demand.id && d.orgId === demand.orgId);
      if (idx >= 0) {
        assertVersion(state.shiftDemands[idx]!.revision, opts?.expectedVersion, "Shift");
        state.shiftDemands[idx] = demand;
      } else {
        state.shiftDemands.unshift(demand);
      }
      commit();
      return demand;
    },

    async listShiftAssignments(orgId, opts) {
      const state = wf();
      return (state.shiftAssignments ?? []).filter((a) => {
        if (a.orgId !== orgId) return false;
        if (opts?.shiftId && a.shiftId !== opts.shiftId) return false;
        if (opts?.employeeId && a.employeeId !== opts.employeeId) return false;
        return true;
      });
    },

    async getShiftAssignment(orgId, id) {
      const state = wf();
      return (state.shiftAssignments ?? []).find((a) => a.id === id && a.orgId === orgId) ?? null;
    },

    async upsertShiftAssignment(assignment, opts) {
      const state = wf();
      state.shiftAssignments ??= [];
      const idx = state.shiftAssignments.findIndex((a) => a.id === assignment.id && a.orgId === assignment.orgId);
      if (idx >= 0) {
        assertVersion(state.shiftAssignments[idx]!.version, opts?.expectedVersion, "Assignment");
        state.shiftAssignments[idx] = assignment;
      } else {
        state.shiftAssignments.unshift(assignment);
      }
      commit();
      return assignment;
    },

    async listTimesheets(orgId, opts) {
      const state = wf();
      return (state.timesheets ?? []).filter((t) => {
        if (t.orgId !== orgId) return false;
        if (opts?.employeeId && t.employeeId !== opts.employeeId) return false;
        return true;
      });
    },

    async getTimesheet(orgId, id) {
      const state = wf();
      return (state.timesheets ?? []).find((t) => t.id === id && t.orgId === orgId) ?? null;
    },

    async upsertTimesheet(timesheet, opts) {
      const state = wf();
      state.timesheets ??= [];
      const idx = state.timesheets.findIndex((t) => t.id === timesheet.id && t.orgId === timesheet.orgId);
      if (idx >= 0) {
        assertVersion(state.timesheets[idx]!.version, opts?.expectedVersion, "Timesheet");
        state.timesheets[idx] = timesheet;
      } else {
        state.timesheets.unshift(timesheet);
      }
      commit();
      return timesheet;
    },

    async listAttendanceEvents(orgId, opts) {
      const state = wf();
      return (state.attendanceEvents ?? []).filter((e) => {
        if (e.orgId !== orgId) return false;
        if (opts?.employeeId && e.employeeId !== opts.employeeId) return false;
        if (opts?.since && e.deviceAt < opts.since) return false;
        return true;
      });
    },

    async insertAttendanceEvent(event) {
      const state = wf();
      state.attendanceEvents ??= [];
      const existing = state.attendanceEvents.find((e) => e.orgId === event.orgId && e.clientOpId === event.clientOpId);
      if (existing) return existing;
      state.attendanceEvents.unshift(event);
      commit();
      return event;
    },

    async listAttendanceCorrections(orgId, opts) {
      const state = wf();
      return (state.attendanceCorrections ?? []).filter((c) => {
        if (c.orgId !== orgId) return false;
        if (opts?.employeeId && c.employeeId !== opts.employeeId) return false;
        if (!statusMatches(c.status, opts?.status)) return false;
        return true;
      });
    },

    async getAttendanceCorrection(orgId, id) {
      const state = wf();
      return (state.attendanceCorrections ?? []).find((c) => c.id === id && c.orgId === orgId) ?? null;
    },

    async insertAttendanceCorrection(correction) {
      const state = wf();
      state.attendanceCorrections ??= [];
      const existing = state.attendanceCorrections.find((c) => c.id === correction.id && c.orgId === correction.orgId);
      if (existing) return existing;
      state.attendanceCorrections.unshift(correction);
      commit();
      return correction;
    },

    async upsertAttendanceCorrection(correction) {
      const state = wf();
      state.attendanceCorrections ??= [];
      const idx = state.attendanceCorrections.findIndex((c) => c.id === correction.id && c.orgId === correction.orgId);
      if (idx >= 0) state.attendanceCorrections[idx] = correction;
      else state.attendanceCorrections.unshift(correction);
      commit();
      return correction;
    },

    async markPayRunNeedsRecalculation(orgId, payRunId, at) {
      const state = wf();
      const runRec = (state.payRuns ?? []).find((p) => p.id === payRunId && p.orgId === orgId);
      if (!runRec) return false;
      if (runRec.status === "needs_recalculation") return true;
      if (runRec.status !== "draft" && runRec.status !== "calculated" && runRec.status !== "approved") {
        return false;
      }
      runRec.status = "needs_recalculation";
      runRec.updatedAt = at;
      runRec.version++;
      commit();
      return true;
    },

    async listOffboardingCases(orgId, opts) {
      const state = wf();
      return (state.offboardingCases ?? []).filter((c) => {
        if (c.orgId !== orgId) return false;
        if (opts?.employeeId && c.employeeId !== opts.employeeId) return false;
        if (!statusMatches(c.status, opts?.status)) return false;
        return true;
      });
    },

    async getOffboardingCase(orgId, id) {
      const state = wf();
      return (state.offboardingCases ?? []).find((c) => c.id === id && c.orgId === orgId) ?? null;
    },

    async upsertOffboardingCase(case_, opts) {
      const state = wf();
      state.offboardingCases ??= [];
      const idx = state.offboardingCases.findIndex((c) => c.id === case_.id && c.orgId === case_.orgId);
      if (idx >= 0) {
        assertVersion(state.offboardingCases[idx]!.version, opts?.expectedVersion, "Offboarding case");
        state.offboardingCases[idx] = case_;
      } else {
        state.offboardingCases.unshift(case_);
      }
      commit();
      return case_;
    },

    async listShiftSwapRequests(orgId, opts) {
      const state = wf();
      return (state.shiftSwapRequests ?? []).filter((r) => {
        if (r.orgId !== orgId) return false;
        if (opts?.assignmentId && r.assignmentId !== opts.assignmentId) return false;
        if (opts?.shiftId && r.shiftId !== opts.shiftId) return false;
        if (opts?.employeeId && r.fromEmployeeId !== opts.employeeId) return false;
        if (
          opts?.partyEmployeeId &&
          r.fromEmployeeId !== opts.partyEmployeeId &&
          r.toEmployeeId !== opts.partyEmployeeId
        ) {
          return false;
        }
        if (!statusMatches(r.status, opts?.status)) return false;
        return true;
      });
    },

    async getShiftSwapRequest(orgId, id) {
      const state = wf();
      return (state.shiftSwapRequests ?? []).find((r) => r.id === id && r.orgId === orgId) ?? null;
    },

    async insertShiftSwapRequest(swap) {
      const state = wf();
      state.shiftSwapRequests ??= [];
      const existing = state.shiftSwapRequests.find((r) => r.id === swap.id && r.orgId === swap.orgId);
      if (existing) return existing;
      state.shiftSwapRequests.unshift(swap);
      commit();
      return swap;
    },

    async upsertShiftSwapRequest(swap, opts) {
      const state = wf();
      state.shiftSwapRequests ??= [];
      const idx = state.shiftSwapRequests.findIndex((r) => r.id === swap.id && r.orgId === swap.orgId);
      if (idx >= 0) {
        assertVersion(state.shiftSwapRequests[idx]!.version, opts?.expectedVersion, "Swap request");
        state.shiftSwapRequests[idx] = swap;
      } else {
        state.shiftSwapRequests.unshift(swap);
      }
      commit();
      return swap;
    },

    async commitShiftSwapApproval(input) {
      const state = wf();
      state.shiftSwapRequests ??= [];
      state.shiftAssignments ??= [];
      const live = state.shiftSwapRequests.find((r) => r.id === input.swap.id && r.orgId === input.swap.orgId);
      if (!live) throw new StorageError("Swap request not found.", "unavailable");
      if (live.status === "approved") {
        const withdrawn =
          state.shiftAssignments.find((a) => a.id === live.assignmentId) ?? input.withdrawnAssignment;
        const created = live.resultingAssignmentId
          ? (state.shiftAssignments.find((a) => a.id === live.resultingAssignmentId) ?? input.newAssignment)
          : null;
        return { swap: live, withdrawnAssignment: withdrawn, newAssignment: created, idempotent: true };
      }
      assertVersion(live.version, input.expectedSwapVersion, "Swap request");
      const asn = state.shiftAssignments.find((a) => a.id === input.withdrawnAssignment.id && a.orgId === input.swap.orgId);
      if (!asn) throw new StorageError("Assignment not found.", "unavailable");
      assertVersion(asn.version, input.expectedAssignmentVersion, "Assignment");

      Object.assign(asn, input.withdrawnAssignment);
      if (input.newAssignment) {
        const existingIdx = state.shiftAssignments.findIndex((a) => a.id === input.newAssignment!.id);
        if (existingIdx >= 0) state.shiftAssignments[existingIdx] = input.newAssignment;
        else state.shiftAssignments.unshift(input.newAssignment);
      }
      Object.assign(live, input.swap);
      commit();
      return {
        swap: live,
        withdrawnAssignment: asn,
        newAssignment: input.newAssignment,
        idempotent: false,
      };
    },

    async listExtraHoursRequests(orgId, opts) {
      const state = wf();
      return (state.extraHoursRequests ?? []).filter((r) => {
        if (r.orgId !== orgId) return false;
        if (opts?.employeeId && r.employeeId !== opts.employeeId) return false;
        if (opts?.shiftId && r.shiftId !== opts.shiftId) return false;
        if (!statusMatches(r.status, opts?.status)) return false;
        return true;
      });
    },

    async getExtraHoursRequest(orgId, id) {
      const state = wf();
      return (state.extraHoursRequests ?? []).find((r) => r.id === id && r.orgId === orgId) ?? null;
    },

    async insertExtraHoursRequest(request) {
      const state = wf();
      state.extraHoursRequests ??= [];
      const existing = state.extraHoursRequests.find((r) => r.id === request.id && r.orgId === request.orgId);
      if (existing) return existing;
      state.extraHoursRequests.unshift(request);
      commit();
      return request;
    },

    async upsertExtraHoursRequest(request) {
      const state = wf();
      state.extraHoursRequests ??= [];
      const idx = state.extraHoursRequests.findIndex((r) => r.id === request.id && r.orgId === request.orgId);
      if (idx >= 0) state.extraHoursRequests[idx] = request;
      else state.extraHoursRequests.unshift(request);
      commit();
      return request;
    },

    async commitExtraHoursDecision(input) {
      const state = wf();
      state.extraHoursRequests ??= [];
      state.shiftAssignments ??= [];
      const live = state.extraHoursRequests.find((r) => r.id === input.request.id && r.orgId === input.request.orgId);
      if (!live) throw new StorageError("Extra hours request not found.", "unavailable");
      const target = input.approve ? "approved" : "declined";
      if (live.status === target) {
        return { request: live, newAssignment: input.newAssignment, idempotent: true };
      }
      if (live.status !== "pending" && live.status !== input.request.status) {
        throw new StorageError("This request has already been decided.", "conflict");
      }
      if (input.newAssignment) {
        const exists = state.shiftAssignments.some((a) => a.id === input.newAssignment!.id);
        if (!exists) state.shiftAssignments.unshift(input.newAssignment);
      }
      Object.assign(live, input.request);
      commit();
      return { request: live, newAssignment: input.newAssignment, idempotent: false };
    },

    async revokeOrgMembership(orgId, userId) {
      const state = db();
      const before = state.members.length;
      state.members = state.members.filter((m) => !(m.orgId === orgId && m.userId === userId));
      const revoked = state.members.length < before;
      if (revoked) commit();
      return { revoked };
    },

    async findOrgMembership(orgId, userId) {
      const state = db();
      const member = (state.members ?? []).find((m) => m.orgId === orgId && m.userId === userId);
      return member ? { id: member.id, role: member.role } : null;
    },

    async countOrgOwners(orgId) {
      const state = db();
      return (state.members ?? []).filter((m) => m.orgId === orgId && m.role === "owner").length;
    },

    async upsertScheduledJob(job) {
      const state = wf();
      state.scheduledWorkforceJobs ??= [];
      const byId = state.scheduledWorkforceJobs.findIndex((j) => j.id === job.id);
      if (byId >= 0) {
        state.scheduledWorkforceJobs[byId] = job;
      } else {
        const byKey = state.scheduledWorkforceJobs.findIndex((j) => j.idempotencyKey === job.idempotencyKey);
        if (byKey >= 0) state.scheduledWorkforceJobs[byKey] = job;
        else state.scheduledWorkforceJobs.unshift(job);
      }
      commit();
      return job;
    },

    async getScheduledJob(orgId, id) {
      const state = wf();
      return (state.scheduledWorkforceJobs ?? []).find((j) => j.id === id && j.orgId === orgId) ?? null;
    },

    async getScheduledJobByIdempotencyKey(idempotencyKey) {
      const state = wf();
      return (state.scheduledWorkforceJobs ?? []).find((j) => j.idempotencyKey === idempotencyKey) ?? null;
    },

    async listDueScheduledJobs(kind, asOf) {
      const state = wf();
      const asOfMs = asOf.getTime();
      return (state.scheduledWorkforceJobs ?? []).filter(
        (j) => j.kind === kind && j.status === "pending" && jobDueAt(j) <= asOfMs,
      );
    },

    async claimScheduledJob(id, asOf, leaseMs = 300_000) {
      const state = wf();
      state.scheduledWorkforceJobs ??= [];
      const job = state.scheduledWorkforceJobs.find((j) => j.id === id);
      if (!job || job.status !== "pending") return null;
      if (jobDueAt(job) > asOf.getTime()) return null;
      const at = new Date().toISOString();
      job.status = "running";
      job.attempts += 1;
      job.leaseExpiresAt = new Date(asOf.getTime() + Math.max(leaseMs, 1_000)).toISOString();
      job.updatedAt = at;
      commit();
      // Return the live store object so callers/tests keep a consistent reference.
      return job;
    },

    async recoverExpiredScheduledJobLeases(kind, asOf, backoffMs = 60_000) {
      const state = wf();
      state.scheduledWorkforceJobs ??= [];
      const asOfMs = asOf.getTime();
      let recovered = 0;
      const at = new Date().toISOString();
      for (const job of state.scheduledWorkforceJobs) {
        if (job.kind !== kind || job.status !== "running" || !job.leaseExpiresAt) continue;
        if (new Date(job.leaseExpiresAt).getTime() >= asOfMs) continue;
        job.status = "pending";
        job.leaseExpiresAt = undefined;
        job.nextAttemptAt = backoffMs > 0 ? new Date(asOfMs + backoffMs).toISOString() : undefined;
        job.lastError = job.lastError || "Recovered after lease expiry";
        job.updatedAt = at;
        recovered++;
      }
      if (recovered > 0) commit();
      return recovered;
    },

    async heartbeatScheduledJob(id, leaseExpiresAt) {
      const state = wf();
      const job = (state.scheduledWorkforceJobs ?? []).find((j) => j.id === id);
      if (!job || job.status !== "running") return;
      job.leaseExpiresAt = leaseExpiresAt.toISOString();
      job.updatedAt = new Date().toISOString();
      commit();
    },

    async updateScheduledJob(job) {
      const state = wf();
      state.scheduledWorkforceJobs ??= [];
      const idx = state.scheduledWorkforceJobs.findIndex((j) => j.id === job.id);
      if (idx < 0) {
        state.scheduledWorkforceJobs.unshift(job);
        commit();
        return job;
      }
      // Mutate the live store object in place so held references stay current.
      const live = state.scheduledWorkforceJobs[idx]!;
      Object.assign(live, job);
      commit();
      return live;
    },

    async listOffers(orgId, opts) {
      const state = wf();
      return (state.offers ?? []).filter((o) => {
        if (o.orgId !== orgId) return false;
        if (opts?.applicationId && o.applicationId !== opts.applicationId) return false;
        return true;
      });
    },
    async getOffer(orgId, offerId) {
      const state = wf();
      return (state.offers ?? []).find((o) => o.id === offerId && o.orgId === orgId) ?? null;
    },
    async getOfferById(offerId) {
      const state = wf();
      return (state.offers ?? []).find((o) => o.id === offerId) ?? null;
    },
    async insertOffer(offer) {
      const state = wf();
      state.offers ??= [];
      state.offers.unshift(offer);
      commit();
      return offer;
    },
    async upsertOffer(offer) {
      const state = wf();
      state.offers ??= [];
      const idx = state.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) state.offers[idx] = offer;
      else state.offers.unshift(offer);
      commit();
      return offer;
    },
    async withdrawIssuedOffersForApplication(orgId, applicationId, at) {
      const state = wf();
      let n = 0;
      for (const o of state.offers ?? []) {
        if (o.orgId === orgId && o.applicationId === applicationId && o.status === "issued") {
          o.status = "withdrawn";
          o.updatedAt = at;
          n++;
        }
      }
      if (n) commit();
      return n;
    },

    async listContracts(orgId, opts) {
      const state = wf();
      return (state.contracts ?? []).filter((c) => {
        if (c.orgId !== orgId) return false;
        if (opts?.offerId && c.offerId !== opts.offerId) return false;
        return true;
      });
    },
    async getContract(orgId, contractId) {
      const state = wf();
      return (state.contracts ?? []).find((c) => c.id === contractId && c.orgId === orgId) ?? null;
    },
    async getContractById(contractId) {
      const state = wf();
      return (state.contracts ?? []).find((c) => c.id === contractId) ?? null;
    },
    async insertContract(contract) {
      const state = wf();
      state.contracts ??= [];
      const existing = state.contracts.find(
        (c) => c.offerId === contract.offerId && c.offerRevision === contract.offerRevision && c.status !== "revoked",
      );
      if (existing) return { contract: existing, created: false };
      state.contracts.unshift(contract);
      commit();
      return { contract, created: true };
    },
    async upsertContract(contract) {
      const state = wf();
      state.contracts ??= [];
      const idx = state.contracts.findIndex((c) => c.id === contract.id);
      if (idx >= 0) state.contracts[idx] = contract;
      else state.contracts.unshift(contract);
      commit();
      return contract;
    },

    async listOnboardingTasks(orgId, opts) {
      const state = wf();
      return (state.onboardingTasks ?? []).filter((t) => {
        if (t.orgId !== orgId) return false;
        if (opts?.employeeId && t.employeeId !== opts.employeeId) return false;
        return true;
      });
    },
    async getOnboardingTask(orgId, taskId) {
      const state = wf();
      return (state.onboardingTasks ?? []).find((t) => t.id === taskId && t.orgId === orgId) ?? null;
    },
    async upsertOnboardingTask(task) {
      const state = wf();
      state.onboardingTasks ??= [];
      const idx = state.onboardingTasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) state.onboardingTasks[idx] = task;
      else state.onboardingTasks.push(task);
      commit();
      return task;
    },

    async getPayrollProfile(orgId, employeeId) {
      const state = wf();
      return (state.payrollProfiles ?? []).find((p) => p.orgId === orgId && p.employeeId === employeeId) ?? null;
    },
    async upsertPayrollProfile(profile) {
      const state = wf();
      state.payrollProfiles ??= [];
      const idx = state.payrollProfiles.findIndex((p) => p.id === profile.id || (p.orgId === profile.orgId && p.employeeId === profile.employeeId));
      if (idx >= 0) state.payrollProfiles[idx] = profile;
      else state.payrollProfiles.push(profile);
      commit();
      return profile;
    },

    async findEmployeeBySourceOffer(orgId, offerId) {
      const state = wf();
      return (state.employees ?? []).find((e) => e.orgId === orgId && e.sourceOfferId === offerId) ?? null;
    },

    async commitOnboardingFromOffer(input) {
      const state = wf();
      state.employees ??= [];
      state.onboardingTasks ??= [];
      state.payrollProfiles ??= [];
      state.contracts ??= [];

      const existing = state.employees.find((e) => e.orgId === input.employee.orgId && e.sourceOfferId === input.employee.sourceOfferId);
      if (existing) {
        if (input.signedContractId) {
          const contract = state.contracts.find((c) => c.id === input.signedContractId);
          if (contract) contract.employeeId = existing.id;
        }
        commit();
        return { employee: existing, idempotent: true };
      }

      if (input.mode === "link") {
        const idx = state.employees.findIndex((e) => e.id === input.employee.id && e.orgId === input.employee.orgId);
        if (idx >= 0) state.employees[idx] = input.employee;
        else state.employees.unshift(input.employee);
      } else {
        state.employees.unshift(input.employee);
        for (const task of input.tasks) {
          if (!state.onboardingTasks.some((t) => t.employeeId === task.employeeId && t.kind === task.kind)) {
            state.onboardingTasks.push(task);
          }
        }
        if (!state.payrollProfiles.some((p) => p.employeeId === input.payrollProfile.employeeId)) {
          state.payrollProfiles.push(input.payrollProfile);
        }
      }

      if (input.signedContractId) {
        const contract = state.contracts.find((c) => c.id === input.signedContractId);
        if (contract) contract.employeeId = input.employee.id;
      }
      commit();
      return { employee: input.employee, idempotent: false };
    },
  };
}


/** Eager singleton for demo mode (same in-memory store as db()). */
export const demoWorkforceRepo: WorkforceRepo = createDemoWorkforceRepo();

/** Test helper: ensure demo collections exist before contract assertions. */
export function ensureDemoWorkforceSeeded() {
  wf(db());
}
