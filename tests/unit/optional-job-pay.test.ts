import { describe, expect, it } from "vitest";
import { buildDefaultQuestions, answersToFacts } from "@/lib/forms/questions";
import { emptyJobDetails, jobPayBasis, jobToDetails, salaryFromDetails } from "@/lib/jobs/details";
import { jobDetailsSchema, type JobDetailsInput } from "@/lib/jobs/schema";
import { evaluateCandidateSide } from "@/lib/matching/two-way";
import { formatSalaryRange } from "@/lib/matching/units";
import type { Candidate, Job } from "@/lib/domain/types";

const details = (patch: Partial<JobDetailsInput> = {}): JobDetailsInput => ({
  ...emptyJobDetails("AUD"),
  title: "Retail Team Member",
  description: "Serve customers and keep the shop floor stocked and tidy.",
  locationLabel: "Sydney CBD 2000",
  ...patch,
});

describe("job details pay is optional", () => {
  it("starts new jobs with blank pay/hours and optional toggles off", () => {
    const d = emptyJobDetails();
    expect(d.salaryMin).toBe("");
    expect(d.salaryMax).toBe("");
    expect(d.hoursMin).toBe("");
    expect(d.hoursMax).toBe("");
    expect(d.includePay).toBe(false);
    expect(d.includeHours).toBe(false);
    expect(d.includeStartDate).toBe(false);
    expect(d.includeDeadline).toBe(false);
  });

  it("requires hours only when Include hours is ticked", () => {
    expect(jobDetailsSchema.safeParse(details({ includeHours: true })).success).toBe(false);
    expect(jobDetailsSchema.safeParse(details({ includeHours: true, hoursMin: 10, hoursMax: 20 })).success).toBe(true);
    expect(jobDetailsSchema.safeParse(details({ includeHours: true, hoursMin: 20, hoursMax: 10 })).success).toBe(false);
  });

  it("accepts blank pay and stores no salary when Include pay is unticked", () => {
    const parsed = jobDetailsSchema.safeParse(details());
    expect(parsed.success).toBe(true);
    expect(parsed.data?.salaryMin).toBeUndefined();
    expect(parsed.data?.salaryMax).toBeUndefined();
    expect(salaryFromDetails(parsed.data!)).toBeUndefined();
  });

  it("requires pay amounts when Include pay is ticked", () => {
    const blank = jobDetailsSchema.safeParse(details({ includePay: true }));
    expect(blank.success).toBe(false);
    expect(blank.error?.issues.some((i) => i.message.includes("Include pay"))).toBe(true);
    expect(jobDetailsSchema.safeParse(details({ includePay: true, salaryMin: 30 })).success).toBe(true);
  });

  it("requires dates only when their Include toggles are ticked", () => {
    expect(jobDetailsSchema.safeParse(details({ includeStartDate: true })).success).toBe(false);
    expect(jobDetailsSchema.safeParse(details({ includeStartDate: true, startDate: "2026-11-01" })).success).toBe(true);
    expect(jobDetailsSchema.safeParse(details({ includeDeadline: true })).success).toBe(false);
    expect(jobDetailsSchema.safeParse(details({ includeDeadline: true, deadline: "2026-11-15" })).success).toBe(true);
  });

  it("rejects a maximum below the minimum only when both are entered", () => {
    const bad = jobDetailsSchema.safeParse(details({ salaryMin: 32, salaryMax: 28 }));
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toBe("Maximum pay must be at least the minimum.");
    expect(jobDetailsSchema.safeParse(details({ salaryMin: 28, salaryMax: 32 })).success).toBe(true);
    expect(jobDetailsSchema.safeParse(details({ salaryMin: 32, salaryMax: "" })).success).toBe(true);
  });

  it("rejects negative pay", () => {
    expect(jobDetailsSchema.safeParse(details({ salaryMin: -1 })).success).toBe(false);
  });

  it("treats a single amount as a fixed rate", () => {
    expect(salaryFromDetails(details({ salaryMin: 30, salaryMax: "" }))).toEqual({ min: 30, max: 30, currency: "AUD", period: "hour" });
    expect(salaryFromDetails(details({ salaryMin: "", salaryMax: 30, period: "week" }))).toEqual({ min: 30, max: 30, currency: "AUD", period: "week" });
    expect(formatSalaryRange({ min: 30, max: 30, currency: "AUD", period: "hour" })).toBe("A$30.00/hr");
    expect(formatSalaryRange({ min: 28, max: 32, currency: "AUD", period: "hour" })).toBe("A$28.00–A$32.00/hr");
  });
});

const baseJob = {
  id: "job_x",
  title: "Retail Team Member",
  industry: "Retail",
  employmentTypes: ["part_time"],
  arrangement: "onsite",
  weeklyHours: { min: 15, max: 25 },
  location: { lat: -33.8688, lng: 151.2093, label: "Sydney CBD, NSW", city: "Sydney", country: "Australia" },
  requirements: [],
} as unknown as Job;

describe("jobs without listed pay", () => {
  const candidate: Pick<Candidate, "preferences" | "location"> = {
    location: { lat: -33.8915, lng: 151.2767, label: "Bondi", city: "Sydney", country: "Australia" },
    preferences: {
      desiredTitles: [],
      industries: ["Retail"],
      employmentTypes: ["part_time"],
      arrangements: ["onsite"],
      salary: { amount: 60, currency: "AUD", period: "hour" },
      weeklyHours: { min: 15, max: 25 },
      preferredLocations: [],
      maxCommuteKm: 15,
      willingToRelocate: false,
    },
  };

  it("treats missing job pay as unknown, never a mismatch", () => {
    const r = evaluateCandidateSide(baseJob, candidate);
    const pay = r.dimensions.find((d) => d.key === "salary");
    expect(pay?.status).toBe("unknown");
    expect(r.dimensions.every((d) => d.status === "aligned" || d.status === "unknown")).toBe(true);
    expect(r.summary).toMatch(/^Aligns with your preferences/);
  });

  it("still flags low listed pay as a mismatch", () => {
    const r = evaluateCandidateSide({ ...baseJob, salary: { min: 28, max: 32, currency: "AUD", period: "hour" } }, candidate);
    expect(r.dimensions.find((d) => d.key === "salary")?.status).toBe("misaligned");
  });

  it("keeps the edit form blank and the currency from the location", () => {
    const d = jobToDetails({ ...baseJob, department: "", positions: 1, description: "", responsibilities: [] } as Job);
    expect(d.salaryMin).toBe("");
    expect(d.salaryMax).toBe("");
    expect(d.currency).toBe("AUD");
    expect(jobPayBasis({ ...baseJob, location: { ...baseJob.location, label: "Perth, WA", country: "Australia", city: "Perth" } })).toEqual({ currency: "AUD", period: "hour" });
  });

  it("asks and records pay expectations without crashing", () => {
    const job = {
      ...baseJob,
      requirements: [
        { id: "r1", label: "Pay", kind: "preferred", weight: 10, attribute: "salary_expectation", spec: { type: "salary_range", min: 25, max: 30, currency: "AUD", period: "hour" }, order: 0 },
      ],
    } as Job;
    const questions = buildDefaultQuestions(job);
    const q = questions.find((x) => x.attribute === "salary_expectation")!;
    expect(q.label).toBe("Expected pay (AUD per hour)");
    const facts = answersToFacts(job, questions, { [q.id]: 29 }, new Date("2026-10-13T00:00:00Z"));
    expect(facts.salary_expectation?.value).toEqual({ kind: "money", value: { amount: 29, currency: "AUD", period: "hour" } });
  });
});
