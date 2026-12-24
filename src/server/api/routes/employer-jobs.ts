import "server-only";
import { z } from "zod";
import type { Requirement } from "@/lib/domain/types";
import { searchLocalities, localityLabel } from "@/lib/geo/au-localities";
import { emptyJobDetails, INDUSTRIES, salaryFromDetails } from "@/lib/jobs/details";
import { JOB_PRESETS, presetKeysForOrg } from "@/lib/jobs/presets";
import { weightForPriority } from "@/lib/jobs/priority";
import type { JobDetailsInput } from "@/lib/jobs/schema";
import { newRequirement, REQUIREMENT_TEMPLATES, type JobContext } from "@/components/jobs/requirement-templates";
import { createJob } from "@/server/actions/jobs";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { parseBody, parseQuery, unwrap } from "../http";
import { route, type ApiContext } from "../router";

/**
 * Create a job from the phone app. Uses the same rules as the website wizard:
 * the same details checks, requirement templates, fairness guard, presets and publish limits.
 */

const EMPLOYMENT_TYPES = [
  { value: "full_time", label: "Full time" },
  { value: "part_time", label: "Part time" },
  { value: "casual", label: "Casual" },
  { value: "contract", label: "Contract" },
  { value: "temporary", label: "Temporary" },
] as const;

/** Templates the app offers. Ones needing a detailed editor stay on the website. */
const APP_TEMPLATES = ["work_rights", "weekly", "shift", "experience", "language", "start", "licence", "location", "industry", "qualification", "document", "custom_yes_no", "custom_text", "salary"];

function clean(v: JobDetailsInput): JobDetailsInput {
  return {
    ...v,
    positions: v.positions ?? 1,
    responsibilities: (v.responsibilities ?? []).map((r) => r.trim()).filter(Boolean),
    startDate: v.includeStartDate ? v.startDate : "",
    deadline: v.includeDeadline ? v.deadline : "",
    salaryMin: v.includePay ? v.salaryMin : "",
    salaryMax: v.includePay ? v.salaryMax : "",
    hoursMin: v.includeHours ? v.hoursMin : "",
    hoursMax: v.includeHours ? v.hoursMax : "",
  };
}

async function jobForm() {
  const ctx = await requireEmployer("jobs:create");
  const base = emptyJobDetails("AUD");
  const presetKeys = presetKeysForOrg(ctx.org.id, dataMode() === "demo");
  return {
    defaults: base,
    industries: INDUSTRIES,
    employmentTypes: EMPLOYMENT_TYPES,
    presets: JOB_PRESETS.filter((p) => presetKeys.includes(p.key)).map((p) => ({ key: p.key, label: p.label, description: p.description, details: p.details(base), requirementCount: p.requirements().length })),
    templates: REQUIREMENT_TEMPLATES.filter((t) => APP_TEMPLATES.includes(t.key)).map((t) => {
      const sample = t.build({ currency: "AUD", period: "hour", country: "Australia", location: { lat: base.lat as number, lng: base.lng as number, label: base.locationLabel } });
      return { key: t.key, label: t.label, description: t.description, type: t.type, defaultKind: sample.kind ?? "preferred", defaultLabel: sample.label, needsPay: t.key === "salary" };
    }),
    canPublish: ctx.can("jobs:publish"),
  };
}

async function locations(c: ApiContext) {
  await requireEmployer("jobs:create");
  const { q } = parseQuery(c.query, z.object({ q: z.string().max(60).default("") }));
  return {
    matches: searchLocalities(q, 10).map((l) => ({ label: localityLabel(l), city: l.city, state: l.state, lat: l.lat, lng: l.lng })),
  };
}

const requirementPick = z.object({
  templateKey: z.string().min(1).max(40),
  /** Older app builds send only kind; newer ones send a priority level. */
  kind: z.enum(["essential", "preferred"]).optional(),
  priority: z.enum(["must", "top", "high", "nice"]).optional(),
  label: z.string().trim().min(3).max(160),
  /** Numeric templates (years of experience): the minimum. */
  min: z.number().min(0).max(100).optional(),
});

const createSchema = z.object({
  details: z.record(z.string(), z.unknown()),
  presetKey: z.string().max(60).optional(),
  requirements: z.array(requirementPick).max(20).default([]),
  publish: z.boolean(),
});

async function create(c: ApiContext) {
  const body = await parseBody(c.req, createSchema);
  const ctx = await requireEmployer("jobs:create");
  const details = clean({ ...emptyJobDetails("AUD"), ...(body.details as Partial<JobDetailsInput>) } as JobDetailsInput);
  let requirements: Requirement[];
  if (body.presetKey) {
    const keys = presetKeysForOrg(ctx.org.id, dataMode() === "demo");
    const preset = JOB_PRESETS.find((p) => p.key === body.presetKey && keys.includes(p.key));
    if (!preset) return unwrap({ ok: false, error: "That job setup isn't available for this organisation." });
    requirements = preset.requirements();
  } else {
    const pay = salaryFromDetails(details);
    const jobCtx: JobContext = {
      currency: details.currency,
      period: details.period,
      country: details.country,
      location: { lat: Number(details.lat), lng: Number(details.lng), label: details.locationLabel },
      salaryMin: pay?.min,
      salaryMax: pay?.max,
    };
    requirements = [];
    for (const [i, pick] of body.requirements.entries()) {
      const t = REQUIREMENT_TEMPLATES.find((x) => x.key === pick.templateKey && APP_TEMPLATES.includes(x.key));
      if (!t) return unwrap({ ok: false, error: `Unknown requirement: ${pick.templateKey}` });
      const why = t.unavailable?.(jobCtx);
      if (why) return unwrap({ ok: false, error: `${t.label}: ${why}.` });
      const r = newRequirement(t, jobCtx, i);
      const level = pick.priority ?? (pick.kind === "essential" ? "must" : pick.kind === "preferred" ? "high" : r.kind === "essential" ? "must" : "high");
      r.kind = level === "must" ? "essential" : "preferred";
      r.weight = weightForPriority(level);
      r.label = pick.label;
      if (pick.min != null && r.spec.type === "numeric") r.spec = { ...r.spec, min: pick.min };
      requirements.push(r);
    }
  }
  const res = await createJob(details, requirements, body.publish);
  if (!res.ok && res.issues?.length) return unwrap({ ok: false, error: `${res.error} ${res.issues.map((i) => i.message).join(" ")}` });
  return unwrap(res);
}

export const employerJobRoutes = [
  route("GET", "/employer/job-form", jobForm),
  route("GET", "/employer/locations", locations),
  route("POST", "/employer/jobs", create),
];
