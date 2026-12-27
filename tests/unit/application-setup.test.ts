import { describe, expect, it } from "vitest";
import { addCustomQuestion, ensureStandardApplicationQuestions, setAvailability, setResumeRequired, setWorkRights } from "@/lib/forms/application-setup";
import { buildDefaultQuestions, validateAnswers } from "@/lib/forms/questions";
import type { Job } from "@/lib/domain/types";

const job = {
  id: "job_test",
  requirements: [{ id: "r1", label: "Right to work", kind: "essential", weight: 10, attribute: "work_rights", spec: { type: "yes_no" }, order: 0 }],
  location: { lat: 0, lng: 0, label: "Melbourne", city: "Melbourne", country: "Australia" },
} as Job;

describe("application setup", () => {
  it("requires a resume by default and lets the employer switch that off", () => {
    const questions = buildDefaultQuestions(job);
    const resume = questions.find((q) => q.type === "file");
    expect(resume?.required).toBe(true);
    expect(setResumeRequired(questions, false, job.id).find((q) => q.type === "file")?.required).toBe(false);
  });

  it("adds availability and a yes description only when the employer asks for them", () => {
    let questions = buildDefaultQuestions(job);
    questions = setAvailability(questions, true, true, job.id);
    questions = addCustomQuestion(questions, { label: "Do you have similar experience to this role?", type: "yes_no", required: true, askDescriptionIfYes: true }, job.id);
    const availability = questions.find((q) => q.type === "availability_grid");
    const parent = questions.find((q) => q.label.startsWith("Do you have similar"));
    const followUp = questions.find((q) => q.showIf?.questionId === parent?.id);
    expect(availability?.required).toBe(true);
    expect(followUp?.type).toBe("long_text");
    expect(followUp?.required).toBe(true);

    const availabilityAnswer = {
      timezone: "Australia/Melbourne",
      days: {
        mon: { status: "available", blocks: [{ start: 540, end: 1020 }] },
        tue: { status: "unknown", blocks: [] },
        wed: { status: "unknown", blocks: [] },
        thu: { status: "unknown", blocks: [] },
        fri: { status: "unknown", blocks: [] },
        sat: { status: "unknown", blocks: [] },
        sun: { status: "unknown", blocks: [] },
      },
    };
    const skipped = validateAnswers(questions, { [parent!.id]: false, [`${job.id}-work-rights`]: true, [availability!.id]: availabilityAnswer });
    expect(skipped.ok).toBe(true);

    const missing = validateAnswers(questions, { [parent!.id]: true, [`${job.id}-work-rights`]: true, [availability!.id]: availabilityAnswer });
    expect(missing.ok).toBe(false);
  });

  it("can leave right to work optional", () => {
    const questions = setWorkRights(buildDefaultQuestions(job), true, false, "Australia", job.id);
    expect(questions.find((q) => q.attribute === "work_rights")?.required).toBe(false);
  });

  it("starts a job application with availability and resume", () => {
    const questions = ensureStandardApplicationQuestions([], "job_new");
    expect(questions.find((q) => q.type === "availability_grid")?.required).toBe(true);
    expect(questions.find((q) => q.type === "file")?.required).toBe(true);
  });
});
