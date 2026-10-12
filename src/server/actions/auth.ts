"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/config/env";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { emptyAvailability } from "@/lib/domain/time";
import type { Candidate, Organisation, User } from "@/lib/domain/types";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { endSession, getEmployerContext, getSessionUser, homeFor, startSession } from "@/server/auth/session";
import { DEMO_IDS } from "@/server/demo/seed";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";

export type FormState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

function safeNext(next: unknown): string | null {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

const loginSchema = z.object({ email: z.email("Enter a valid email address"), password: z.string().min(1, "Enter your password") });

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    password: form.get("password"),
  });
  if (!parsed.success) return { fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const limit = rateLimit(`login:${parsed.data.email}`, 8, 10 * 60_000);
  if (!limit.ok) return { error: "Too many sign-in attempts. Please wait a few minutes and try again." };

  const state = db();
  const user = state.users.find((u) => u.email.toLowerCase() === parsed.data.email);
  const cred = user && state.credentials.find((c) => c.userId === user.id);
  if (!user || !cred || !verifyPassword(parsed.data.password, cred.passwordHash)) {
    return { error: "That email and password combination didn't match an account." };
  }
  await startSession(user.id);
  redirect(safeNext(form.get("next")) ?? homeFor(user));
}

const PERSONAS: Record<string, { userId: string; orgId?: string }> = {
  owner: { userId: DEMO_IDS.maya, orgId: DEMO_IDS.northwind },
  recruiter: { userId: DEMO_IDS.daniel, orgId: DEMO_IDS.northwind },
  hiring_manager: { userId: DEMO_IDS.priya, orgId: DEMO_IDS.northwind },
  candidate: { userId: DEMO_IDS.sam },
  platform_admin: { userId: DEMO_IDS.alex },
};

/** One-click persona sign-in. Only available while running on the demo data adapter. */
export async function demoLogin(form: FormData) {
  if (env.APP_DATA_MODE !== "demo") throw new Error("Demo sign-in is disabled outside demo mode.");
  const persona = PERSONAS[String(form.get("persona"))];
  if (!persona) throw new Error("Unknown demo persona.");
  const user = db().users.find((u) => u.id === persona.userId);
  if (!user) throw new Error("Demo persona is missing from the demo data. Reset the demo data and try again.");
  await startSession(user.id, persona.orgId);
  redirect(safeNext(form.get("next")) ?? homeFor(user));
}

export async function logout() {
  await endSession();
  redirect("/login");
}

export async function switchOrganisation(form: FormData) {
  const ctx = await getEmployerContext();
  const orgId = String(form.get("orgId"));
  if (!ctx || !ctx.memberships.some((m) => m.org.id === orgId)) throw new Error("You are not a member of that organisation.");
  await startSession(ctx.user.id, orgId);
  redirect("/employer/dashboard");
}

const signupSchema = z
  .object({
    accountType: z.enum(["employer", "candidate"]),
    name: z.string().trim().min(2, "Enter your full name").max(80),
    email: z.email("Enter a valid email address").max(120),
    password: z.string().min(10, "Use at least 10 characters").max(200),
    organisation: z.string().trim().max(80).optional(),
    terms: z.literal("on", { error: "Please accept the terms to continue" }),
  })
  .refine((v) => v.accountType === "candidate" || (v.organisation && v.organisation.length >= 2), {
    path: ["organisation"],
    message: "Enter your organisation name",
  });

export async function signup(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signupSchema.safeParse({
    accountType: form.get("accountType"),
    name: form.get("name"),
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    password: form.get("password"),
    organisation: form.get("organisation") || undefined,
    terms: form.get("terms"),
  });
  if (!parsed.success) return { fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const v = parsed.data;
  const state = db();
  if (state.users.some((u) => u.email.toLowerCase() === v.email)) {
    return { fieldErrors: { email: "An account with this email already exists. Try signing in." } };
  }
  const now = new Date().toISOString();
  const user: User = { id: newId("usr"), email: v.email, name: v.name, createdAt: now, isDemo: false };
  state.users.push(user);
  state.credentials.push({ userId: user.id, passwordHash: hashPassword(v.password) });

  let orgId: string | undefined;
  if (v.accountType === "employer") {
    const org: Organisation = {
      id: newId("org"),
      name: v.organisation!,
      slug:
        v
          .organisation!.toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "")
          .slice(0, 40) || "org",
      industry: "Not specified",
      headquarters: "",
      planId: "free",
      createdAt: now,
      isDemo: false,
      settings: { defaultCurrency: "AUD", timezone: "Australia/Sydney", clarificationAutopilot: true, clarificationResponseDays: 4, clarificationMaxReminders: 2, pipelineStages: DEFAULT_PIPELINE },
    };
    state.organisations.push(org);
    state.members.push({ id: newId("mem"), orgId: org.id, userId: user.id, role: "owner", title: "Owner", assignedJobIds: [], joinedAt: now });
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    state.subscriptions.push({ id: newId("sub"), orgId: org.id, planId: "free", status: "active", provider: "mock", currentPeriodStart: now, currentPeriodEnd: end, cancelAtPeriodEnd: false });
    audit({ orgId: org.id, actorId: user.id, action: "organisation.created", targetType: "organisation", targetId: org.id });
    orgId = org.id;
  } else {
    const candidate: Candidate = {
      id: newId("cand"),
      userId: user.id,
      fullName: v.name,
      preferredName: v.name.split(" ")[0],
      email: v.email,
      location: { lat: -33.8688, lng: 151.2093, label: "Not set", city: "", country: "" },
      headline: "",
      summary: "",
      searchStatus: "actively_looking",
      experience: [],
      skills: [],
      qualifications: [],
      yearsExperience: 0,
      availability: emptyAvailability("Australia/Sydney"),
      preferences: { desiredTitles: [], industries: [], employmentTypes: [], arrangements: [], preferredLocations: [], willingToRelocate: false },
      marketplace: { discoverable: false, paused: false, hiddenOrgIds: [] },
      consents: [{ id: newId("cns"), type: "application_processing", granted: true, at: now, context: "Accepted terms at sign-up" }],
      notificationPrefs: { inApp: true, email: false, clarificationRequests: true, invitations: false, jobRecommendations: true, maxClarificationsPerWeek: 3 },
      profileUpdatedAt: now,
      availabilityUpdatedAt: now,
      salaryUpdatedAt: now,
      createdAt: now,
      applicantOnly: false,
      isDemo: false,
    };
    state.candidates.push(candidate);
    user.candidateId = candidate.id;
  }
  commit();
  await startSession(user.id, orgId);
  redirect(v.accountType === "employer" ? "/employer/dashboard?welcome=1" : "/candidate/settings/details?welcome=1");
}

export async function currentUserHome(): Promise<string | null> {
  const s = await getSessionUser();
  return s ? homeFor(s.user) : null;
}
