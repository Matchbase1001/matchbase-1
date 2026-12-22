import "server-only";
import { abnHeldByVerifiedOrganisation } from "@/lib/abn/legitimacy";
import { commit, db } from "@/server/demo/store";
import type { HiringRepo } from "./hiring-repo";

function statusMatches<T extends string>(status: T, filter?: T | T[]): boolean {
  if (!filter) return true;
  if (Array.isArray(filter)) return filter.includes(status);
  return status === filter;
}

export function createDemoHiringRepo(): HiringRepo {
  return {
    async getJob(orgId, jobId) {
      return db().jobs.find((j) => j.id === jobId && j.orgId === orgId) ?? null;
    },
    async getJobById(jobId) {
      return db().jobs.find((j) => j.id === jobId) ?? null;
    },
    async getJobBySlug(slug) {
      return db().jobs.find((j) => j.slug === slug) ?? null;
    },
    async listJobs(orgId, opts) {
      return db().jobs.filter((j) => {
        if (j.orgId !== orgId) return false;
        if (!statusMatches(j.status, opts?.status)) return false;
        if (opts?.marketplaceVisible !== undefined && j.marketplaceVisible !== opts.marketplaceVisible) return false;
        return true;
      });
    },
    async upsertJob(job) {
      const state = db();
      const idx = state.jobs.findIndex((j) => j.id === job.id);
      if (idx >= 0) state.jobs[idx] = job;
      else state.jobs.unshift(job);
      commit([job.id]);
      return job;
    },
    async deleteJob(orgId, jobId) {
      const state = db();
      const before = state.jobs.length;
      state.jobs = state.jobs.filter((j) => !(j.id === jobId && j.orgId === orgId));
      if (state.jobs.length === before) return false;
      state.applications = state.applications.filter((a) => a.jobId !== jobId);
      state.clarifications = state.clarifications.filter((c) => c.jobId !== jobId);
      state.interviews = state.interviews.filter((i) => i.jobId !== jobId);
      state.candidateInvitations = state.candidateInvitations.filter((i) => i.jobId !== jobId);
      commit();
      return true;
    },

    async getCandidate(candidateId) {
      return db().candidates.find((c) => c.id === candidateId) ?? null;
    },
    async getCandidateByUserId(userId) {
      return db().candidates.find((c) => c.userId === userId) ?? null;
    },
    async getCandidateByEmail(email) {
      const needle = email.toLowerCase();
      return db().candidates.find((c) => c.email.toLowerCase() === needle) ?? null;
    },
    async hasApplicationForEmail(jobId, email) {
      const state = db();
      const needle = email.trim().toLowerCase();
      const ids = new Set(state.candidates.filter((c) => c.email.trim().toLowerCase() === needle).map((c) => c.id));
      return state.applications.some((a) => a.jobId === jobId && ids.has(a.candidateId));
    },
    async upsertCandidate(candidate) {
      const state = db();
      const idx = state.candidates.findIndex((c) => c.id === candidate.id);
      if (idx >= 0) state.candidates[idx] = candidate;
      else state.candidates.unshift(candidate);
      commit();
      return candidate;
    },
    async listDiscoverableCandidates(opts) {
      return db()
        .candidates.filter((c) => c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly && !c.marketplace.hiddenOrgIds.includes(opts.viewerOrgId))
        .slice(0, opts.limit ?? 500);
    },

    async getApplication(orgId, applicationId) {
      return db().applications.find((a) => a.id === applicationId && a.orgId === orgId) ?? null;
    },
    async getApplicationById(applicationId) {
      return db().applications.find((a) => a.id === applicationId) ?? null;
    },
    async listApplications(orgId, opts) {
      return db().applications.filter((a) => {
        if (a.orgId !== orgId) return false;
        if (opts?.jobId && a.jobId !== opts.jobId) return false;
        if (opts?.candidateId && a.candidateId !== opts.candidateId) return false;
        if (!statusMatches(a.stage, opts?.stage)) return false;
        return true;
      });
    },
    async insertApplication(application) {
      const state = db();
      const existing = state.applications.find((a) => a.jobId === application.jobId && a.candidateId === application.candidateId);
      if (existing) return { application: existing, created: false };
      state.applications.unshift(application);
      commit([application.jobId]);
      return { application, created: true };
    },
    async upsertApplication(application) {
      const state = db();
      const idx = state.applications.findIndex((a) => a.id === application.id);
      if (idx >= 0) state.applications[idx] = application;
      else state.applications.unshift(application);
      commit([application.jobId]);
      return application;
    },

    async listClarifications(orgId, opts) {
      return db().clarifications.filter((c) => {
        if (c.orgId !== orgId) return false;
        if (opts?.applicationId && c.applicationId !== opts.applicationId) return false;
        if (opts?.candidateId && c.candidateId !== opts.candidateId) return false;
        if (!statusMatches(c.status, opts?.status)) return false;
        return true;
      });
    },
    async getClarification(orgId, id) {
      return db().clarifications.find((c) => c.id === id && c.orgId === orgId) ?? null;
    },
    async getClarificationById(id) {
      return db().clarifications.find((c) => c.id === id) ?? null;
    },
    async insertClarification(request) {
      const state = db();
      const existing = state.clarifications.find(
        (c) => c.applicationId === request.applicationId && c.requirementId === request.requirementId && c.attribute === request.attribute && c.status === "pending",
      );
      if (existing) return { request: existing, created: false };
      state.clarifications.unshift(request);
      commit([request.jobId]);
      return { request, created: true };
    },
    async upsertClarification(request) {
      const state = db();
      const idx = state.clarifications.findIndex((c) => c.id === request.id);
      if (idx >= 0) state.clarifications[idx] = request;
      else state.clarifications.unshift(request);
      commit([request.jobId]);
      return request;
    },

    async listInterviews(orgId, opts) {
      return db().interviews.filter((i) => {
        if (i.orgId !== orgId) return false;
        if (opts?.applicationId && i.applicationId !== opts.applicationId) return false;
        if (opts?.candidateId && i.candidateId !== opts.candidateId) return false;
        if (!statusMatches(i.status, opts?.status)) return false;
        return true;
      });
    },
    async getInterview(orgId, id) {
      return db().interviews.find((i) => i.id === id && i.orgId === orgId) ?? null;
    },
    async getInterviewById(id) {
      return db().interviews.find((i) => i.id === id) ?? null;
    },
    async insertInterview(interview) {
      db().interviews.unshift(interview);
      commit([interview.jobId]);
      return interview;
    },
    async upsertInterview(interview) {
      const state = db();
      const idx = state.interviews.findIndex((i) => i.id === interview.id);
      if (idx >= 0) state.interviews[idx] = interview;
      else state.interviews.unshift(interview);
      commit([interview.jobId]);
      return interview;
    },
    async appendInterviewFeedback(interviewId, feedback) {
      const interview = db().interviews.find((i) => i.id === interviewId);
      if (!interview) throw new Error(`Interview ${interviewId} not found`);
      if (!interview.feedback.some((f) => f.id === feedback.id)) {
        interview.feedback.push(feedback);
        interview.updatedAt = feedback.at;
        commit([interview.jobId]);
      }
      return interview;
    },

    async listTalentPools(orgId) {
      return db().talentPools.filter((p) => p.orgId === orgId);
    },
    async getTalentPool(orgId, poolId) {
      return db().talentPools.find((p) => p.id === poolId && p.orgId === orgId) ?? null;
    },
    async upsertTalentPool(pool) {
      const state = db();
      const idx = state.talentPools.findIndex((p) => p.id === pool.id);
      if (idx >= 0) state.talentPools[idx] = pool;
      else state.talentPools.push(pool);
      commit();
      return pool;
    },

    async listInvitations(opts) {
      return db().candidateInvitations.filter((i) => {
        if (opts.orgId && i.orgId !== opts.orgId) return false;
        if (opts.candidateId && i.candidateId !== opts.candidateId) return false;
        return true;
      });
    },
    async getInvitation(id) {
      return db().candidateInvitations.find((i) => i.id === id) ?? null;
    },
    async insertInvitation(invitation) {
      const state = db();
      const existing = state.candidateInvitations.find((i) => i.jobId === invitation.jobId && i.candidateId === invitation.candidateId);
      if (existing) return { invitation: existing, created: false };
      state.candidateInvitations.unshift(invitation);
      commit();
      return { invitation, created: true };
    },
    async upsertInvitation(invitation) {
      const state = db();
      const idx = state.candidateInvitations.findIndex((i) => i.id === invitation.id);
      if (idx >= 0) state.candidateInvitations[idx] = invitation;
      else state.candidateInvitations.unshift(invitation);
      commit();
      return invitation;
    },

    async abnHeldByVerifiedOrganisation(abn, exceptOrgId) {
      return abnHeldByVerifiedOrganisation(db().organisations, abn, exceptOrgId);
    },
  };
}

export const demoHiringRepo: HiringRepo = createDemoHiringRepo();
