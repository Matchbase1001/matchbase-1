"use server";

import { revalidatePath } from "next/cache";
import { checkLimit } from "@/lib/billing/plans";
import { emptyAvailability } from "@/lib/domain/time";
import type { Application, ApplicationSource, Candidate, Facts, ImportJob } from "@/lib/domain/types";
import { MAX_IMPORT_ROWS, validateRows, type ColumnMapping } from "@/lib/import/csv";
import { jobPayBasis } from "@/lib/jobs/details";
import { assertJobAccess, requireEmployer } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { getJobMatches } from "@/server/services/matching";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const SOURCES: ApplicationSource[] = ["seek", "indeed", "linkedin", "referral", "website", "qr_code", "hosted_form"];

/**
 * Imports applicants for a job from mapped CSV rows. Rows are re-validated on
 * the server. Imported people become applicant-only records private to this
 * organisation; they are never linked to marketplace profiles automatically.
 */
export async function importApplicants(
  jobId: string,
  rows: Record<string, string>[],
  mapping: ColumnMapping,
  fileName: string,
): Promise<ActionResult<{ importJobId: string; imported: number; duplicates: number; errors: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("import:run");
    if (!ctx.hasFeature("csv_import")) throw new UserFacingError("CSV import isn't included in your plan.");
    if (!Array.isArray(rows) || rows.length === 0) throw new UserFacingError("The file has no data rows.");
    if (rows.length > MAX_IMPORT_ROWS) throw new UserFacingError(`Import at most ${MAX_IMPORT_ROWS.toLocaleString("en")} rows at a time.`);
    const state = db();
    const job = assertJobAccess(
      ctx,
      state.jobs.find((j) => j.id === jobId),
    );
    const byId = new Map(state.candidates.map((c) => [c.id, c]));
    const existing = new Set(
      state.applications
        .filter((a) => a.jobId === job.id)
        .map((a) => byId.get(a.candidateId)?.email.toLowerCase())
        .filter((e): e is string => !!e),
    );
    const results = validateRows(
      rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [String(k).slice(0, 80), String(v ?? "").slice(0, 2000)]))),
      mapping,
      existing,
    );
    const valid = results.filter((r) => r.ok && r.data);

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const thisMonth = state.applications.filter((a) => a.orgId === ctx.org.id && Date.parse(a.appliedAt) >= monthStart.getTime()).length;
    const limit = checkLimit(ctx.plan, "applicationsPerMonth", thisMonth, valid.length);
    if (!limit.allowed) throw new UserFacingError(`${limit.reason} Upgrade your plan or import fewer rows.`);

    const now = new Date().toISOString();
    const importJobId = newId("imp");
    for (const r of valid) {
      const d = r.data!;
      const cand: Candidate = {
        id: newId("cand"),
        fullName: d.fullName,
        preferredName: d.fullName.split(" ")[0],
        email: d.email,
        phone: d.phone,
        location: { lat: 0, lng: 0, label: d.location ?? "Not provided", city: "", country: "" },
        headline: "",
        summary: "",
        searchStatus: "actively_looking",
        experience: [],
        skills: d.skills,
        qualifications: [],
        yearsExperience: d.yearsExperience ?? 0,
        availability: emptyAvailability(),
        preferences: { desiredTitles: [], industries: [], employmentTypes: [], arrangements: [], preferredLocations: [], willingToRelocate: false },
        marketplace: { discoverable: false, paused: false, hiddenOrgIds: [] },
        consents: [],
        notificationPrefs: { inApp: false, email: false, clarificationRequests: true, invitations: false, jobRecommendations: false, maxClarificationsPerWeek: 3 },
        profileUpdatedAt: now,
        availabilityUpdatedAt: now,
        salaryUpdatedAt: now,
        createdAt: now,
        applicantOnly: true,
        isDemo: false,
      };
      const meta = { source: "self_reported" as const, updatedAt: now, evidence: `Imported from ${fileName}` };
      const facts: Facts = {};
      if (d.yearsExperience !== undefined) facts.years_experience = { value: { kind: "number", value: d.yearsExperience }, ...meta };
      if (d.skills.length) facts.skills = { value: { kind: "choices", value: d.skills }, ...meta };
      if (d.salaryExpectation !== undefined) facts.salary_expectation = { value: { kind: "money", value: { amount: d.salaryExpectation, ...jobPayBasis(job) } }, ...meta };
      if (d.availabilityDays.length) {
        // Days without times: marked available with no blocks, so specific shift times stay "unknown" and prompt a clarification.
        const av = emptyAvailability();
        for (const day of d.availabilityDays) av.days[day] = { status: "available", blocks: [] };
        cand.availability = av;
        facts.availability = { value: { kind: "availability", value: av }, ...meta };
      }
      state.candidates.push(cand);
      const source = (SOURCES.find((s) => s === d.source?.toLowerCase()) ?? "csv_import") as ApplicationSource;
      const appliedAt = d.appliedAt && !Number.isNaN(Date.parse(d.appliedAt)) ? new Date(d.appliedAt).toISOString() : now;
      const app: Application = {
        id: newId("app"),
        orgId: ctx.org.id,
        jobId: job.id,
        candidateId: cand.id,
        source,
        stage: "applied",
        stageHistory: [{ from: null, to: "applied", at: appliedAt, by: ctx.user.id, note: `Imported from ${fileName}` }],
        facts,
        answers: {},
        documents: [],
        notes: [],
        markedForReview: false,
        appliedAt,
        updatedAt: now,
        importJobId,
      };
      state.applications.push(app);
    }
    const duplicates = results.filter((r) => r.duplicateOf).length;
    const errorRows = results.filter((r) => !r.ok && !r.duplicateOf);
    const record: ImportJob = {
      id: importJobId,
      orgId: ctx.org.id,
      jobId: job.id,
      fileName: fileName.slice(0, 120),
      status: errorRows.length || duplicates ? "completed_with_errors" : "completed",
      totalRows: rows.length,
      importedRows: valid.length,
      duplicateRows: duplicates,
      errorRows: errorRows.length,
      errors: results
        .filter((r) => !r.ok)
        .slice(0, 200)
        .map((r) => ({ row: r.row, message: r.errors.join("; ") })),
      createdBy: ctx.user.id,
      createdAt: now,
    };
    state.importJobs.unshift(record);
    state.usage.push({ id: newId("use"), orgId: ctx.org.id, kind: "application_processed", quantity: valid.length, at: now });
    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "import.completed",
      targetType: "job",
      targetId: job.id,
      detail: `${valid.length} imported, ${duplicates} duplicates, ${errorRows.length} errors from ${fileName}`,
    });
    commit([job.id]);
    getJobMatches(job, "import");
    revalidatePath(`/employer/jobs/${job.id}`, "layout");
    return { importJobId, imported: valid.length, duplicates, errors: errorRows.length };
  });
}
