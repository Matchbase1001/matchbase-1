"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { env } from "@/config/env";
import { decideVerification, toCheckView, type AbnDecision, type DecideOutcome } from "@/lib/abn/decide";
import type { AbnCheckView, AbnLookup } from "@/lib/abn/types";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { lookupAbn } from "@/server/abr/client";
import { emptyAvailability } from "@/lib/domain/time";
import type { Candidate, Organisation, User } from "@/lib/domain/types";
import { normalizeVerificationCode, readSignupFields, toFieldErrors, verificationCodeFormatError } from "@/lib/signup-validation";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { consumeSignupCode, issueSignupCode, signupCodeDeliveryAvailable, signupCodeError } from "@/server/auth/signup-code";
import { endSession, getEmployerContext, getSessionUser, homeFor, startSession } from "@/server/auth/session";
import { DEMO_IDS } from "@/server/demo/seed";
import { commit, db } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { rateLimit } from "@/server/util/rate-limit";

export type FormState =
  | {
      error?: string;
      fieldErrors?: Record<string, string>;
      /** Present after a code is issued. demoCode is only set for demo delivery — it is not emailed. */
      verification?: { email: string; demoCode?: string };
      /** Employer signup: what the ABR said about the ABN. Never includes the ABR GUID. */
      abn?: AbnCheckView;
    }
  | undefined;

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

const CODE_REQUESTS_PER_EMAIL = 5;
const CODE_REQUEST_WINDOW_MS = 10 * 60_000;
const CODE_REQUESTS_PER_IP = 20;

async function limitSignupCodeRequest(email: string): Promise<string | null> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const byEmail = rateLimit(`signup-code:${email}`, CODE_REQUESTS_PER_EMAIL, CODE_REQUEST_WINDOW_MS);
  const byIp = rateLimit(`signup-code-ip:${ip}`, CODE_REQUESTS_PER_IP, CODE_REQUEST_WINDOW_MS);
  if (!byEmail.ok || !byIp.ok) return "Too many verification codes requested. Please wait a few minutes and try again.";
  return null;
}

const ABN_LOOKUPS_PER_IP = 30;

async function checkAbn(v: { abn?: string; organisation?: string; tradingName?: string }): Promise<{ lookup: AbnLookup; view: AbnCheckView } | { error: string }> {
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`abn-lookup-ip:${ip}`, ABN_LOOKUPS_PER_IP, CODE_REQUEST_WINDOW_MS).ok) {
    return { error: "Too many ABN checks. Please wait a few minutes and try again." };
  }
  const lookup = await lookupAbn(v.abn ?? "");
  const typed = { organisation: v.organisation ?? "", tradingName: v.tradingName };
  const view = toCheckView(lookup, typed);
  view.heldElsewhere = abnHeldByAnotherOrg(view.abn);
  return { lookup, view };
}

function abnHeldByAnotherOrg(abn: string) {
  return db().organisations.some((o) => o.abn === abn);
}

function readAbnDecision(form: FormData): AbnDecision | undefined {
  const raw = form.get("abnDecision");
  return raw === "confirm" || raw === "review" ? raw : undefined;
}

export async function signup(_prev: FormState, form: FormData): Promise<FormState> {
  const rawIntent = form.get("intent");
  const intent = rawIntent === "create" ? "create" : rawIntent === "abn" ? "abn" : "code";
  const parsed = readSignupFields(form);
  const emailHint = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const keepVerification = intent !== "code" || _prev?.verification?.email === emailHint;

  if (!parsed.success) {
    return {
      fieldErrors: toFieldErrors(parsed.error),
      ...(keepVerification && emailHint ? { verification: { email: emailHint } } : {}),
    };
  }

  const v = parsed.data;
  const employer = v.accountType === "employer";
  // confirmPassword matched and is dropped here. It is never hashed or stored.
  const state = db();
  const emailTaken = state.users.some((u) => u.email.toLowerCase() === v.email);

  if (intent === "abn") {
    if (!employer) return { verification: { email: v.email } };
    const checked = await checkAbn(v);
    if ("error" in checked) return { error: checked.error, verification: { email: v.email } };
    return { verification: { email: v.email }, abn: checked.view };
  }

  if (intent === "code") {
    const delivery = signupCodeDeliveryAvailable();
    if (!delivery.ok) return { error: delivery.error, ...(keepVerification ? { verification: { email: v.email } } : {}) };
    const limited = await limitSignupCodeRequest(v.email);
    if (limited) return { error: limited, ...(keepVerification ? { verification: { email: v.email } } : {}) };
    if (emailTaken) return { fieldErrors: { email: "An account with this email already exists. Try signing in." } };
    let abnView: AbnCheckView | undefined;
    if (employer) {
      const checked = await checkAbn(v);
      if ("error" in checked) return { error: checked.error };
      abnView = checked.view;
    }
    const code = issueSignupCode(v.email);
    return { verification: { email: v.email, demoCode: code }, ...(abnView ? { abn: abnView } : {}) };
  }

  if (!rateLimit(`signup-verify:${v.email}`, 8, CODE_REQUEST_WINDOW_MS).ok) {
    return { error: "Too many attempts. Please wait a few minutes and try again.", verification: { email: v.email } };
  }
  if (emailTaken) {
    return { fieldErrors: { email: "An account with this email already exists. Try signing in." }, verification: { email: v.email } };
  }

  const code = normalizeVerificationCode(String(form.get("verificationCode") ?? ""));
  const formatError = verificationCodeFormatError(code);
  if (formatError) return { fieldErrors: { verificationCode: formatError }, verification: { email: v.email } };

  // The browser's confirmation is only the person's say-so: check the ABN again before trusting anything.
  let business: Extract<DecideOutcome, { ok: true }> | undefined;
  if (employer) {
    const checked = await checkAbn(v);
    if ("error" in checked) return { error: checked.error, verification: { email: v.email } };
    const outcome = decideVerification({
      lookup: checked.lookup,
      typed: { organisation: v.organisation ?? "", tradingName: v.tradingName },
      decision: readAbnDecision(form),
      chosenName: String(form.get("abnName") ?? "") || undefined,
      abnHeldByOtherOrg: checked.view.heldElsewhere ?? false,
      now: new Date(),
    });
    if (!outcome.ok) return { fieldErrors: { [outcome.field]: outcome.error }, verification: { email: v.email }, abn: checked.view };
    business = outcome;
  }

  const check = consumeSignupCode(v.email, code);
  if (check !== "ok") return { fieldErrors: { verificationCode: signupCodeError(check) }, verification: { email: v.email } };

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
      abn: business?.abn,
      legalName: business?.legalName,
      tradingName: v.tradingName,
      workplaces: v.workplace ? [{ id: newId("wp"), label: v.workplace }] : [],
      verification: business?.verification,
    };
    state.organisations.push(org);
    state.members.push({ id: newId("mem"), orgId: org.id, userId: user.id, role: "owner", title: "Owner", assignedJobIds: [], joinedAt: now });
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    state.subscriptions.push({ id: newId("sub"), orgId: org.id, planId: "free", status: "active", provider: "mock", currentPeriodStart: now, currentPeriodEnd: end, cancelAtPeriodEnd: false });
    audit({ orgId: org.id, actorId: user.id, action: "organisation.created", targetType: "organisation", targetId: org.id });
    if (business) {
      const ver = business.verification;
      audit({
        orgId: org.id,
        actorId: user.id,
        action: "organisation.abn_checked",
        targetType: "organisation",
        targetId: org.id,
        detail: `${ver.status} via ${ver.source}; ABR result ${ver.abr?.result ?? "none"}${ver.reason ? `; ${ver.reason}` : ""}`,
      });
    }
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
