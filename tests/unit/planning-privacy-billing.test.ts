import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { zonedLocalToUtc, utcToZonedLocal } from "@/lib/domain/tz";
import { suggestFromResumeText, totalYears } from "@/lib/extraction/resume-text";
import { suggestLevers } from "@/lib/simulator/levers";
import { ROLE_PERMISSIONS } from "@/server/auth/permissions";
import { db } from "@/server/demo/store";
import { isDiscoverableBy, toPreview } from "@/server/queries/marketplace";
import { billingMode, handleStripeWebhook, startPlanChange } from "@/server/services/billing";
import { hm, req, saturdayEvening } from "./fixtures";

describe("what-if levers", () => {
  const rights = req({ id: "rights", label: "Right to work", attribute: "work_rights", spec: { type: "yes_no", expected: true } });

  it("offers relaxations without touching legally required criteria", () => {
    const levers = suggestLevers([saturdayEvening, rights]);
    const keys = levers.map((l) => l.key);
    expect(keys).toContain("sat-eve:preferred");
    expect(keys).toContain("sat-eve:shorter");
    expect(keys).not.toContain("rights:preferred");
  });

  it("returns new requirement lists and never mutates the job's requirements", () => {
    const original = [saturdayEvening];
    const snapshot = JSON.stringify(original);
    const lever = suggestLevers(original).find((l) => l.key === "sat-eve:shorter")!;
    const next = lever.apply(original);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(next[0].spec).toMatchObject({ slot: { end: hm(18) } });
  });
});

describe("time zones for interviews", () => {
  it("converts Sydney wall-clock time to UTC across daylight saving", () => {
    expect(zonedLocalToUtc("2026-10-12T09:00", "Australia/Sydney")).toBe("2026-10-11T22:00:00.000Z"); // AEDT, UTC+11
    expect(zonedLocalToUtc("2026-06-12T09:00", "Australia/Sydney")).toBe("2026-06-11T23:00:00.000Z"); // AEST, UTC+10
  });

  it("round-trips and rejects malformed input", () => {
    expect(utcToZonedLocal("2026-10-11T22:00:00.000Z", "Australia/Sydney")).toBe("2026-10-12T09:00");
    expect(zonedLocalToUtc("12/10/2026 9am", "Australia/Sydney")).toBeNull();
    expect(zonedLocalToUtc("2026-10-12T09:00", "Not/AZone")).toBeNull();
  });
});

describe("resume text suggestions", () => {
  const text = [
    "Date of birth: 02/03/1998",
    "Nationality: Australian. Married.",
    "Shift Supervisor, Bean Street Café   Mar 2022 – Present",
    "Led a team of 5; rostering and barista training.",
    "Barista at Harbour Coffee   Jan 2019 – Jun 2022",
    "Certificates: RSA, First Aid, Working with Children Check",
  ].join("\n");
  const now = new Date("2026-10-01T00:00:00Z");

  it("suggests skills, qualifications and dated roles with the text that triggered them", () => {
    const s = suggestFromResumeText(text, {}, now);
    expect(s.skills.map((x) => x.value)).toEqual(expect.arrayContaining(["Barista", "Rostering", "Team leadership"]));
    expect(s.qualifications.map((x) => x.value)).toEqual(expect.arrayContaining(["RSA", "First Aid Certificate", "Working with Children Check"]));
    expect(s.experience.map((x) => x.value)).toEqual([
      { title: "Shift Supervisor", employer: "Bean Street Café", startDate: "2022-03-01", endDate: undefined },
      { title: "Barista", employer: "Harbour Coffee", startDate: "2019-01-01", endDate: "2022-06-01" },
    ]);
    for (const x of s.skills) expect(text.replace(/\s+/g, " ")).toContain(x.evidence.replace(/…/g, "").trim());
  });

  it("counts overlapping roles once", () => {
    expect(totalYears([{ start: "2019-01-01", end: "2022-06-01" }, { start: "2022-03-01" }], now)).toBe(7);
    expect(suggestFromResumeText(text, {}, now).yearsExperience?.value).toBe(7);
  });

  it("never extracts protected or personal characteristics", () => {
    const s = suggestFromResumeText(text, {}, now);
    const all = JSON.stringify([s.skills, s.qualifications, s.experience].map((g) => g.map((x) => x.value)));
    expect(all).not.toMatch(/1998|Australian|Married|birth|nationality/i);
  });

  it("skips what the candidate already has", () => {
    const s = suggestFromResumeText(text, { skills: ["barista"], qualifications: ["RSA"] }, now);
    expect(s.skills.map((x) => x.value)).not.toContain("Barista");
    expect(s.qualifications.map((x) => x.value)).not.toContain("RSA");
  });
});

describe("marketplace privacy", () => {
  const state = db();
  const discoverable = state.candidates.find((c) => c.marketplace.discoverable && !c.marketplace.paused && !c.applicantOnly)!;

  it("only opt-in candidates are discoverable, and hidden organisations are respected", () => {
    expect(isDiscoverableBy(discoverable, "org_northwind")).toBe(true);
    expect(isDiscoverableBy({ ...discoverable, marketplace: { ...discoverable.marketplace, hiddenOrgIds: ["org_northwind"] } }, "org_northwind")).toBe(false);
    expect(isDiscoverableBy({ ...discoverable, marketplace: { ...discoverable.marketplace, paused: true } }, "org_northwind")).toBe(false);
    expect(isDiscoverableBy({ ...discoverable, marketplace: { ...discoverable.marketplace, discoverable: false } }, "org_northwind")).toBe(false);
    const applicant = state.candidates.find((c) => c.applicantOnly)!;
    expect(isDiscoverableBy({ ...applicant, marketplace: { ...applicant.marketplace, discoverable: true } }, "org_northwind")).toBe(false);
  });

  it("previews never include name, contact details or coordinates", () => {
    const preview = toPreview(discoverable) as unknown as Record<string, unknown>;
    const json = JSON.stringify(preview);
    expect(json).not.toContain(discoverable.fullName);
    expect(json).not.toContain(discoverable.email);
    if (discoverable.phone) expect(json).not.toContain(discoverable.phone);
    expect(Object.keys(preview)).not.toEqual(expect.arrayContaining(["email"]));
    expect(json).not.toContain(String(discoverable.location.lat));
  });
});

describe("role permissions", () => {
  it("SQL row-level security mirrors the application's role map", () => {
    const dir = path.join(process.cwd(), "supabase/migrations");
    const latest = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => readFileSync(path.join(dir, f), "utf8"))
      .filter((s) => /function app\.role_permissions\(/.test(s))
      .at(-1);
    expect(latest).toBeDefined();
    const sql = latest!;
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      const m = new RegExp(`when '${role}' then array\\[([^\\]]+)\\]`).exec(sql);
      expect(m, role).not.toBeNull();
      const perms = m![1]
        .match(/'([^']+)'/g)!
        .map((s) => s.slice(1, -1))
        .sort();
      expect(perms, role).toEqual([...ROLE_PERMISSIONS[role]].sort());
    }
  });

  it("hiring managers can't move candidates to offer, manage billing or the team", () => {
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("applications:move_sensitive");
    expect(ROLE_PERMISSIONS.hiring_manager).not.toContain("billing:manage");
    expect(ROLE_PERMISSIONS.admin).not.toContain("billing:manage");
  });

  it("every employer role can create and publish jobs", () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) {
      expect(ROLE_PERMISSIONS[role], role).toEqual(expect.arrayContaining(["jobs:create", "jobs:edit", "jobs:publish"]));
    }
  });
});

describe("billing without Stripe", () => {
  it("runs in clearly simulated mode in demo data mode", () => {
    expect(billingMode()).toBe("mock");
  });

  it("applies simulated plan changes server-side and labels the invoice as simulated", async () => {
    const orgId = "org_harbourline";
    const res = await startPlanChange({ orgId, userId: "usr_grace", email: "grace@example.test", planId: "business" });
    expect(res).toEqual({ url: null, simulated: true });
    const sub = db().subscriptions.find((s) => s.orgId === orgId)!;
    expect(sub).toMatchObject({ planId: "business", status: "active", provider: "mock" });
    expect(db().invoices.find((i) => i.orgId === orgId)?.provider).toBe("mock");
  });

  it("refuses self-serve enterprise and ignores webhooks when Stripe isn't configured", async () => {
    await expect(startPlanChange({ orgId: "org_harbourline", userId: "usr_grace", email: "g@example.test", planId: "enterprise" })).rejects.toThrow(/Contact sales/);
    expect(await handleStripeWebhook("{}", "t=1,v1=abc")).toEqual({ status: 404, message: "Stripe not configured" });
  });
});
