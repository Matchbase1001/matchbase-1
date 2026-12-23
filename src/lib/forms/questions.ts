import { skillsRelated } from "@/lib/domain/skill-match";
import type { AnswerValue, ApplicationQuestion, Candidate, ExperienceEntry, Facts, Job, QualificationFact, WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability, inputToMinutes, minutesToInput, sanitizeAvailability } from "@/lib/domain/time";
import { jobPayBasis } from "@/lib/jobs/details";
import { uniqueSkills } from "@/lib/profile/experience";

/**
 * Builds a sensible default hosted application form from a job's requirements:
 * every requirement attribute gets exactly one question, so answers feed the
 * matching engine directly. Employers can then edit, add, or reorder questions.
 */
export function buildDefaultQuestions(job: Pick<Job, "id" | "requirements" | "location" | "salary">): ApplicationQuestion[] {
  const attrs = new Set(job.requirements.map((r) => r.attribute));
  const qs: Omit<ApplicationQuestion, "order">[] = [];
  const q = (id: string, rest: Omit<ApplicationQuestion, "id" | "order">) => qs.push({ id: `${job.id}-${id}`, ...rest });

  if (attrs.has("work_rights")) {
    q("work-rights", {
      label: `Do you have the right to work in ${job.location.country}?`,
      help: "We only ask this because it is a legal requirement for the role.",
      type: "yes_no",
      required: true,
      attribute: "work_rights",
    });
  }
  if (attrs.has("drivers_licence")) {
    q("licence", { label: "Do you hold a current driver's licence?", type: "yes_no", required: true, attribute: "drivers_licence" });
  }
  if (attrs.has("availability")) {
    q("availability", {
      label: "Your weekly availability",
      help: "Tell us when you can usually work. You can leave finish times blank if you're unsure.",
      type: "availability_grid",
      required: true,
      attribute: "availability",
    });
  }
  if (attrs.has("years_experience")) {
    q("experience", { label: "Years of relevant experience", type: "number", required: true, attribute: "years_experience" });
  }
  const skillsReq = job.requirements.find((r) => r.attribute === "skills" && r.spec.type === "multi_choice");
  if (skillsReq && skillsReq.spec.type === "multi_choice") {
    q("skills", { label: "Which of these skills do you have?", type: "multi_choice", required: false, options: skillsReq.spec.options, attribute: "skills" });
  }
  const qualReqs = job.requirements.filter((r) => r.spec.type === "qualification");
  if (qualReqs.length) {
    const options = qualReqs.flatMap((r) => (r.spec.type === "qualification" ? [r.spec.names[0]] : []));
    q("quals", {
      label: "Which of these do you currently hold?",
      help: "Select all that apply. You can upload evidence later.",
      type: "multi_choice",
      required: false,
      options,
      attribute: "qualifications",
    });
  }
  if (attrs.has("salary_expectation")) {
    const basis = jobPayBasis(job);
    q("salary", {
      label: `Expected pay (${basis.currency} per ${basis.period})`,
      type: "number",
      required: false,
      attribute: "salary_expectation",
    });
  }
  if (attrs.has("start_date")) {
    q("start", { label: "Earliest start date", type: "date", required: false, attribute: "start_date" });
  }
  q("about", { label: "Anything else you'd like us to know?", type: "long_text", required: false });
  q("resume", { label: "Resume (PDF or DOCX, optional)", type: "file", required: false });
  q("cover-letter", {
    label: "Cover letter",
    help: "Paste or type a cover letter, or upload a PDF or DOCX below. You can use either, or both.",
    type: "long_text",
    required: false,
  });
  q("cover-letter-file", { label: "Cover letter file (PDF or DOCX, optional)", type: "file", required: false });
  return qs.map((x, i) => ({ ...x, order: i }));
}

export function isCoverLetterFileQuestion(question: { id: string; label: string }): boolean {
  return question.id.endsWith("-cover-letter-file") || /cover letter file/i.test(question.label);
}

export function isResumeFileQuestion(question: { id: string; type: string; label: string }): boolean {
  return question.type === "file" && !isCoverLetterFileQuestion(question);
}

/** Existing jobs keep their saved questions. Cover letter paste and upload are added when missing. */
export function withCoverLetterQuestions(jobId: string, questions: ApplicationQuestion[]): ApplicationQuestion[] {
  const next = [...questions];
  const hasText = next.some((question) => question.id.endsWith("-cover-letter") || question.id === "cover-letter" || /^cover letter$/i.test(question.label));
  const hasFile = next.some((question) => isCoverLetterFileQuestion(question));
  const order = next.reduce((max, question) => Math.max(max, question.order), -1);
  if (!hasText) {
    next.push({
      id: `${jobId}-cover-letter`,
      label: "Cover letter",
      help: "Paste or type a cover letter, or upload a PDF or DOCX. You can use either, or both.",
      type: "long_text",
      required: false,
      order: order + 1,
    });
  }
  if (!hasFile) {
    next.push({
      id: `${jobId}-cover-letter-file`,
      label: "Cover letter file (PDF or DOCX, optional)",
      type: "file",
      required: false,
      order: order + 2,
    });
  }
  return next;
}

export function visibleQuestions(questions: ApplicationQuestion[], answers: Record<string, AnswerValue>): ApplicationQuestion[] {
  return [...questions]
    .sort((a, b) => a.order - b.order)
    .filter((qq) => {
      if (!qq.showIf) return true;
      const v = answers[qq.showIf.questionId];
      return v === qq.showIf.equals || String(v) === String(qq.showIf.equals);
    });
}

export type AnswerValidation = { ok: true; value: Record<string, AnswerValue> } | { ok: false; errors: Record<string, string> };

function isBlank(v: AnswerValue | undefined) {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

/**
 * Server-side validation of hosted-form answers. Only questions visible under
 * the submitted answers are kept; answers to hidden or unknown questions are
 * dropped. File questions are validated separately with the upload.
 */
export function validateAnswers(questions: ApplicationQuestion[], input: Record<string, unknown>): AnswerValidation {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, AnswerValue>;
  const errors: Record<string, string> = {};
  const value: Record<string, AnswerValue> = {};
  // Visibility depends on answers, so resolve it against the raw input first.
  for (const q of visibleQuestions(questions, raw)) {
    if (q.type === "file") continue;
    let v = raw[q.id] as AnswerValue | undefined;
    if (isBlank(v)) {
      if (q.required && q.type !== "availability_grid") errors[q.id] = "This question is required.";
      if (q.type !== "availability_grid") continue;
    }
    switch (q.type) {
      case "short_text":
      case "long_text": {
        const max = q.type === "short_text" ? 300 : q.id.endsWith("-cover-letter") || q.id === "cover-letter" ? 8000 : 4000;
        if (typeof v !== "string") errors[q.id] = "Enter text.";
        else if (v.trim().length > max) errors[q.id] = `Keep this under ${max.toLocaleString("en")} characters.`;
        else value[q.id] = v.trim();
        break;
      }
      case "yes_no":
        if (v === "yes" || v === "true") v = true;
        if (v === "no" || v === "false") v = false;
        if (typeof v !== "boolean") errors[q.id] = "Choose yes or no.";
        else value[q.id] = v;
        break;
      case "single_choice":
        if (typeof v !== "string" || !(q.options ?? []).includes(v)) errors[q.id] = "Choose one of the options.";
        else value[q.id] = v;
        break;
      case "multi_choice":
        if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === "string" && (q.options ?? []).includes(x))) errors[q.id] = "Choose from the listed options.";
        else value[q.id] = Array.from(new Set(v));
        break;
      case "number": {
        const n = typeof v === "number" ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
        if (!Number.isFinite(n) || n < 0 || n > 10_000_000) errors[q.id] = "Enter a valid number.";
        else value[q.id] = n;
        break;
      }
      case "date":
        if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) errors[q.id] = "Choose a valid date.";
        else value[q.id] = v;
        break;
      case "time_range":
        if (typeof v !== "string" || !parseTimeRange(v)) errors[q.id] = "Enter a start time, and a finish time after it if you know it.";
        else value[q.id] = v;
        break;
      case "availability_grid": {
        const av = sanitizeAvailability(v);
        if (!av) errors[q.id] = "Check your availability times.";
        else if (q.required && Object.values(av.days).every((d) => d.status === "unknown")) errors[q.id] = "Tell us about at least one day.";
        else value[q.id] = av;
        break;
      }
    }
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

/** "09:00-20:00" or "09:00-" (no finish time). */
export function parseTimeRange(value: string): { start: number; end: number | null } | null {
  const [s, e] = value.split("-");
  const start = inputToMinutes(s ?? "");
  if (start === null) return null;
  if (!e) return { start, end: null };
  const end = inputToMinutes(e);
  if (end === null || end <= start) return null;
  return { start, end };
}

export function answersToFacts(
  job: Pick<Job, "salary" | "requirements" | "location">,
  questions: ApplicationQuestion[],
  answers: Record<string, AnswerValue>,
  now: Date,
  /** Availability to refine with day-specific answers when the form has no availability grid (e.g. from a saved profile). */
  baseAvailability?: WeeklyAvailability,
): Facts {
  const at = now.toISOString();
  const facts: Facts = {};
  const meta = { source: "self_reported" as const, updatedAt: at, evidence: "Application form answer" };
  for (const qq of visibleQuestions(questions, answers)) {
    const v = answers[qq.id];
    if (v === undefined || v === null || v === "" || !qq.attribute) continue;
    switch (qq.attribute) {
      case "work_rights":
      case "drivers_licence":
        if (typeof v === "boolean") facts[qq.attribute] = { value: { kind: "boolean", value: v }, ...meta };
        break;
      case "availability":
        if (typeof v === "object" && !Array.isArray(v)) facts.availability = { value: { kind: "availability", value: v as WeeklyAvailability }, ...meta };
        break;
      case "years_experience":
        if (typeof v === "number" || typeof v === "string") facts.years_experience = { value: { kind: "number", value: Number(v) }, ...meta };
        break;
      case "skills":
        if (Array.isArray(v)) facts.skills = { value: { kind: "choices", value: v }, ...meta };
        break;
      case "qualifications":
        if (Array.isArray(v)) {
          facts.qualifications = {
            value: { kind: "qualifications", value: v.map((name) => ({ name, source: "self_reported" as const })) },
            ...meta,
          };
        }
        break;
      case "salary_expectation":
        if (typeof v === "number" || typeof v === "string") {
          facts.salary_expectation = {
            value: { kind: "money", value: { amount: Number(v), ...jobPayBasis(job) } },
            ...meta,
          };
        }
        break;
      case "start_date":
        if (typeof v === "string") facts.start_date = { value: { kind: "date", value: v }, ...meta };
        break;
      default:
        if (typeof v === "boolean") facts[qq.attribute] = { value: { kind: "boolean", value: v }, ...meta };
        else if (typeof v === "number") facts[qq.attribute] = { value: { kind: "number", value: v }, ...meta };
        else if (Array.isArray(v)) facts[qq.attribute] = { value: { kind: "choices", value: v }, ...meta };
        else if (typeof v === "string") facts[qq.attribute] = { value: { kind: "text", value: v }, ...meta };
    }
  }

  // Day-specific questions refine availability: "Available on Saturdays?" then "Which hours?".
  const dayQuestions = visibleQuestions(questions, answers).filter((qq) => qq.day && (qq.type === "yes_no" || qq.type === "time_range"));
  if (dayQuestions.length) {
    const base = facts.availability?.value.kind === "availability" ? structuredClone(facts.availability.value.value) : baseAvailability ? structuredClone(baseAvailability) : emptyAvailability();
    let changed = false;
    for (const qq of dayQuestions) {
      const v = answers[qq.id];
      const day = qq.day!;
      if (qq.type === "yes_no" && typeof v === "boolean") {
        if (!v) base.days[day] = { status: "unavailable", blocks: [] };
        else if (base.days[day].status !== "available") base.days[day] = { status: "available", blocks: [] };
        changed = true;
      }
      if (qq.type === "time_range" && typeof v === "string") {
        const range = parseTimeRange(v);
        if (range) {
          base.days[day] = { status: "available", blocks: [range] };
          changed = true;
        }
      }
    }
    if (changed) facts.availability = { value: { kind: "availability", value: base }, ...meta };
  }
  return facts;
}

/** Prefills a job's form from the candidate's saved profile. Only fills what the profile actually states. */
export function prefillAnswers(job: Pick<Job, "salary" | "requirements" | "location">, questions: ApplicationQuestion[], c: Candidate): Record<string, AnswerValue> {
  const out: Record<string, AnswerValue> = {};
  const basis = jobPayBasis(job);
  for (const q of questions) {
    if (q.day && (q.type === "yes_no" || q.type === "time_range")) {
      const day = c.availability.days[q.day];
      if (q.type === "yes_no" && day.status !== "unknown") out[q.id] = day.status === "available";
      if (q.type === "time_range" && day.status === "available" && day.blocks[0]) {
        const b = day.blocks[0];
        out[q.id] = `${minutesToInput(b.start)}-${b.end === null ? "" : minutesToInput(b.end)}`;
      }
      continue;
    }
    switch (q.attribute) {
      case "work_rights":
        if (c.workRights !== undefined) out[q.id] = c.workRights;
        break;
      case "availability":
        if (Object.values(c.availability.days).some((d) => d.status !== "unknown")) out[q.id] = c.availability;
        break;
      case "years_experience":
        if (c.experience.length || c.yearsExperience > 0) out[q.id] = c.yearsExperience;
        break;
      case "skills": {
        const skills = profileSkillNames(c);
        const picked = (q.options ?? []).filter((option) => skills.some((skill) => namesMatch(skill, option)));
        if (picked.length) out[q.id] = picked;
        break;
      }
      case "qualifications": {
        const picked = (q.options ?? []).filter((option) => c.qualifications.some((item) => namesMatch(item.name, option)));
        if (picked.length) out[q.id] = picked;
        break;
      }
      case "salary_expectation":
        if (c.preferences.salary && c.preferences.salary.currency === basis.currency && c.preferences.salary.period === basis.period) out[q.id] = c.preferences.salary.amount;
        break;
      case "start_date":
        if (c.preferences.startDate) out[q.id] = c.preferences.startDate.slice(0, 10);
        break;
    }
  }
  return out;
}

/** A skill counts when it is on the profile, on a role, or on an offer the candidate accepted. */
export function profileSkillNames(c: Pick<Candidate, "skills" | "experience" | "skillOffers">): string[] {
  const accepted = (c.skillOffers ?? []).filter((offer) => offer.acceptedAt && !offer.declinedAt).map((offer) => offer.name);
  return uniqueSkills([...c.skills, ...c.experience.flatMap((entry) => entry.skills ?? []), ...accepted]);
}

/** Skills an employer can treat as verified. Hidden confirmations and uploaded files do not count. */
export function verifiedSkillNames(c: Pick<Candidate, "experience" | "skillOffers">): string[] {
  const fromRoles = c.experience.filter(roleVerificationCounts).flatMap((entry) => entry.skills ?? []);
  const fromOffers = (c.skillOffers ?? []).filter((offer) => offer.acceptedAt && !offer.declinedAt).map((offer) => offer.name);
  return uniqueSkills([...fromRoles, ...fromOffers]);
}

function roleVerificationCounts(entry: ExperienceEntry): boolean {
  const verification = entry.verification;
  return Boolean(verification && verification.status === "verified" && !verification.hiddenFromShare && verification.method !== "evidence");
}

function namesMatch(a: string, b: string): boolean {
  if (skillsRelated(a, b)) return true;
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (left.length < 3 || right.length < 3) return false;
  return left.includes(right) || right.includes(left);
}

function sameQualification(prior: QualificationFact, name: string): boolean {
  return namesMatch(prior.name, name);
}

/**
 * Form answers replace the profile fact for that question.
 * Verification still follows the profile skill or qualification the answer refers to.
 * An application that was already stored is not passed through here.
 */
export function mergeProfileFacts(profile: Facts, answers: Facts): Facts {
  const facts: Facts = { ...profile, ...answers };
  const verified = profile.skills?.verifiedValues ?? [];
  const answeredSkills = answers.skills?.value.kind === "choices" ? answers.skills.value.value : null;
  if (verified.length && answeredSkills && answers.skills) {
    const kept = verified.filter((name) => answeredSkills.some((choice) => namesMatch(name, choice)));
    if (kept.length) facts.skills = { ...answers.skills, verifiedValues: kept };
  }
  const profileQualifications = profile.qualifications;
  const priorQuals = profileQualifications?.value.kind === "qualifications" ? profileQualifications.value.value : [];
  const answerQualifications = answers.qualifications;
  if (priorQuals.length && answerQualifications?.value.kind === "qualifications") {
    const items = answerQualifications.value.value;
    facts.qualifications = {
      ...answerQualifications,
      value: {
        kind: "qualifications",
        value: items.map((item) => {
          const prior = priorQuals.find((qualification) => sameQualification(qualification, item.name));
          return prior ? { ...prior, name: item.name } : item;
        }),
      },
    };
  }
  return facts;
}

/** Facts derived from a reusable candidate profile (used for marketplace matching and profile-based applications). */
export function profileToFacts(c: Candidate): Facts {
  const meta = (updatedAt: string) => ({ source: "self_reported" as const, updatedAt });
  // Empty profile sections are treated as unknown (not as "has none"), so they prompt a question instead of a mismatch.
  const facts: Facts = {
    availability: { value: { kind: "availability", value: c.availability }, ...meta(c.availabilityUpdatedAt) },
  };
  const skills = profileSkillNames(c);
  const verified = verifiedSkillNames(c).filter((name) => skills.some((skill) => namesMatch(skill, name)));
  if (skills.length) facts.skills = { value: { kind: "choices", value: skills }, ...meta(c.profileUpdatedAt), ...(verified.length ? { verifiedValues: verified } : {}) };
  if (c.qualifications.length) facts.qualifications = { value: { kind: "qualifications", value: c.qualifications }, ...meta(c.profileUpdatedAt) };
  if (c.experience.length || c.yearsExperience > 0) facts.years_experience = { value: { kind: "number", value: c.yearsExperience }, ...meta(c.profileUpdatedAt) };
  if (c.location.city) facts.location = { value: { kind: "location", value: c.location }, ...meta(c.profileUpdatedAt) };
  if (c.workRights !== undefined) facts.work_rights = { value: { kind: "boolean", value: c.workRights }, ...meta(c.profileUpdatedAt) };
  if (c.preferences.salary) {
    facts.salary_expectation = { value: { kind: "money", value: c.preferences.salary }, ...meta(c.salaryUpdatedAt) };
  }
  if (c.preferences.startDate) facts.start_date = { value: { kind: "date", value: c.preferences.startDate }, ...meta(c.profileUpdatedAt) };
  const industries = Array.from(new Set(c.experience.map((e) => e.industry)));
  if (industries.length) facts.industry_experience = { value: { kind: "choices", value: industries }, ...meta(c.profileUpdatedAt) };
  return facts;
}
