import "server-only";
import { currentBearer, isRevokedDemoToken } from "@/server/auth/bearer";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { env } from "@/config/env";
import type { Candidate, Job, OrgMember, Organisation, Subscription, SubscriptionPlan, User } from "@/lib/domain/types";
import { DEFAULT_PLANS, getPlan, hasFeature, subscriptionGrantsAccess } from "@/lib/billing/plans";
import type { FeatureKey } from "@/lib/domain/types";
import { memberSeesJob, resolveAccess, type MemberAccess } from "@/lib/access/member-access";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { OAUTH_SIGNUP_COOKIE, PREVIEW_DEMO_COOKIE, SESSION_COOKIE, SUPABASE_OAUTH_COOKIE, UNLOCK_COOKIE } from "./cookie-name";
import type { Permission } from "./permissions";
import { previewHostsGoogle } from "@/server/auth/oidc";
import { portalHome } from "@/server/auth/portal-admin";
import { isSolePortalEmail } from "@/server/auth/supabase-oauth";
import { loadSupabaseCandidate, loadSupabaseEmployerMemberships, loadSupabaseSessionUser, signOutSupabaseAuth, supabaseUserHasEmployment, supabaseUserHasOrgMembership } from "./supabase-context";
import { perfLog, perfStart } from "@/server/perf-log";
import { requestCache } from "@/server/request-cache";
import { orgProductEntitlements, productsAvailableToMember, resolvePreferredProduct } from "@/lib/products/access";
import { PRODUCT_PREF_KEY } from "@/lib/products/types";
import { HIRING_IMPLEMENTATION_HOME, PRODUCT_HOME } from "@/lib/products/routing";

/**
 * Session handling:
 * - demo mode: HMAC-signed httpOnly cookie carrying user id + active organisation.
 * - supabase mode: identity from Supabase Auth (`userClient` + profiles); the
 *   Matchbase cookie only stores active-org preference and never authorises alone.
 * Context helpers keep the same shape so pages and actions do not change.
 */

interface SessionPayload {
  uid: string;
  org?: string;
  exp: number;
  /** When the person last proved who they are (password, Google or Apple), in seconds. */
  at?: number;
}

const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function sign(data: string) {
  return createHmac("sha256", env.SESSION_SECRET).update(data).digest("base64url");
}

export function encodeSession(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodeSession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (typeof payload.uid !== "string" || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

/** A signed demo-mode session token for the mobile API (7 days). Live mode uses Supabase access tokens instead. */
export function issueDemoSessionToken(userId: string, orgId?: string): { token: string; expiresAt: string } {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS;
  return { token: encodeSession({ uid: userId, org: orgId, exp, at: Math.floor(Date.now() / 1000) }), expiresAt: new Date(exp * 1000).toISOString() };
}

/** Starts a session after sign-in. `keepAuthTime` is for switching organisation, which isn't a fresh sign-in. */
export async function startSession(userId: string, orgId?: string, opts: { keepAuthTime?: boolean } = {}) {
  const jar = await cookies();
  const now = Math.floor(Date.now() / 1000);
  const previous = opts.keepAuthTime ? decodeSession(jar.get(SESSION_COOKIE)?.value) : null;
  const at = previous?.uid === userId ? previous.at : now;
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: now + MAX_AGE_SECONDS, at }), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(UNLOCK_COOKIE);
  jar.delete(OAUTH_SIGNUP_COOKIE);
  jar.delete(PREVIEW_DEMO_COOKIE);
  jar.delete({ name: SUPABASE_OAUTH_COOKIE, path: "/auth" });
  if (dataMode() === "supabase" || previewHostsGoogle()) {
    await signOutSupabaseAuth();
  }
}

export const getSessionUser = requestCache(async (): Promise<{ user: User; activeOrgId?: string; authTime?: number } | null> => {
  const started = perfStart();
  try {
  const bearer = currentBearer();
  if (bearer) {
    if (!bearer.token) return null;
    if (dataMode() === "supabase") {
      const session = await loadSupabaseSessionUser();
      return session ? { user: session.user, activeOrgId: bearer.orgId, authTime: session.authTime } : null;
    }
    const payload = isRevokedDemoToken(bearer.token) ? null : decodeSession(bearer.token);
    const user = payload ? db().users.find((u) => u.id === payload.uid) : undefined;
    return user ? { user, activeOrgId: bearer.orgId ?? payload!.org, authTime: payload!.at } : null;
  }
  if (dataMode() === "supabase") {
    const session = await loadSupabaseSessionUser();
    if (!session) return null;
    // Active org preference only — cookie uid must match the authenticated user.
    const preference = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
    const activeOrgId = preference?.uid === session.user.id ? preference.org : undefined;
    return { user: session.user, activeOrgId, authTime: session.authTime };
  }

  const payload = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!payload) return null;
  const user = db().users.find((u) => u.id === payload.uid);
  return user ? { user, activeOrgId: payload.org, authTime: payload.at } : null;
  } finally {
    perfLog("auth.getSessionUser", started);
  }
});

/** How recently a Google/Apple-only member must have signed in to do something that would otherwise need their password. */
export const RECENT_SIGN_IN_SECONDS = 10 * 60;

/** Whether the person signed in within the last `seconds`. Stands in for a password check for Google and Apple accounts. */
export function signedInRecently(authTime: number | undefined, seconds: number, now = Date.now()): boolean {
  return typeof authTime === "number" && now / 1000 - authTime <= seconds;
}

// ---------------------------------------------------------------------------
// Employer context
// ---------------------------------------------------------------------------

export interface EmployerContext {
  user: User;
  org: Organisation;
  member: OrgMember;
  memberships: { org: Organisation; member: OrgMember }[];
  plan: SubscriptionPlan;
  subscription: Subscription;
  /** The member's permission set, locations and authorised representative status. */
  access: MemberAccess;
  can: (p: Permission) => boolean;
  hasFeature: (f: FeatureKey) => boolean;
}

function buildEmployerContext(args: {
  user: User;
  activeOrgId?: string;
  memberships: { org: Organisation; member: OrgMember }[];
  permissionSets: import("@/lib/domain/types").PermissionSet[];
  subscription: Subscription | undefined;
  plans?: SubscriptionPlan[];
}): EmployerContext | null {
  const { user, activeOrgId, memberships, permissionSets, subscription, plans = DEFAULT_PLANS } = args;
  if (memberships.length === 0) return null;
  const active = memberships.find((m) => m.org.id === activeOrgId) ?? memberships[0];
  const sub =
    subscription ??
    ({
      id: `sub_missing_${active.org.id}`,
      orgId: active.org.id,
      planId: "free",
      status: "canceled",
      provider: "stripe",
      currentPeriodStart: new Date(0).toISOString(),
      currentPeriodEnd: new Date(0).toISOString(),
      cancelAtPeriodEnd: false,
    } satisfies Subscription);
  const lapsed = sub.provider === "mock" && sub.cancelAtPeriodEnd && Date.parse(sub.currentPeriodEnd) < Date.now();
  const effectivePlanId = !lapsed && subscriptionGrantsAccess(sub.status) ? sub.planId : "free";
  const plan = getPlan(plans, effectivePlanId);
  const access = resolveAccess(active.member, permissionSets);
  return {
    user,
    org: active.org,
    member: active.member,
    memberships,
    plan,
    subscription: sub,
    access,
    can: (p) => access.permissions.includes(p),
    hasFeature: (f) => hasFeature(plan, f, plans).allowed,
  };
}

export const getEmployerContext = requestCache(async (): Promise<EmployerContext | null> => {
  const started = perfStart();
  try {
  const session = await getSessionUser();
  if (!session) return null;

  if (dataMode() === "supabase") {
    const { memberships, permissionSets, subscriptionsByOrg } = await loadSupabaseEmployerMemberships(session.user.id);
    const active = memberships.find((m) => m.org.id === session.activeOrgId) ?? memberships[0];
    return buildEmployerContext({
      user: session.user,
      activeOrgId: session.activeOrgId,
      memberships,
      permissionSets,
      subscription: active ? subscriptionsByOrg.get(active.org.id) : undefined,
    });
  }

  const state = db();
  const memberships = state.members
    .filter((m) => m.userId === session.user.id)
    .map((member) => ({ member, org: state.organisations.find((o) => o.id === member.orgId)! }))
    .filter((m) => m.org);
  if (memberships.length === 0) return null;
  const active = memberships.find((m) => m.org.id === session.activeOrgId) ?? memberships[0];
  const subscription = state.subscriptions.find((s) => s.orgId === active.org.id)!;
  return buildEmployerContext({
    user: session.user,
    activeOrgId: session.activeOrgId,
    memberships,
    permissionSets: state.permissionSets ?? [],
    subscription,
    plans: state.plans,
  });
  } finally {
    perfLog("auth.getEmployerContext", started);
  }
});

export async function requireEmployer(permission?: Permission): Promise<EmployerContext> {
  const started = perfStart();
  try {
  const ctx = await getEmployerContext();
  if (!ctx) {
    const session = await getSessionUser();
    redirect(session ? await homeForAsync(session.user) : "/employers/login");
  }
  if (permission && !ctx.can(permission)) {
    throw new AuthorizationError(`Your access (${ctx.access.label}) doesn't include permission: ${permission}`);
  }
  return ctx;
  } finally {
    perfLog("auth.requireEmployer", started);
  }
}

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** Whether the member can see this job: tenant isolation, job assignment and locations. */
export type JobAccessSubject = Pick<Job, "id" | "orgId" | "location">;

export function canSeeJob(ctx: EmployerContext, job: JobAccessSubject | undefined): job is JobAccessSubject {
  return !!job && job.orgId === ctx.org.id && memberSeesJob(ctx.access, ctx.member, job);
}

/** Job-level access. 404s rather than leaking existence. */
export function assertJobAccess<T extends JobAccessSubject>(ctx: EmployerContext, job: T | undefined): T {
  if (!canSeeJob(ctx, job)) notFound();
  return job;
}

export function visibleJobs(ctx: EmployerContext): Job[] {
  // Demo-store path only. Supabase pages must load jobs via RLS-scoped queries.
  return db().jobs.filter((j) => canSeeJob(ctx, j));
}

// ---------------------------------------------------------------------------
// Candidate & platform contexts
// ---------------------------------------------------------------------------

export interface CandidateContext {
  user: User;
  candidate: Candidate;
}

export async function requireCandidate(): Promise<CandidateContext> {
  const session = await getSessionUser();
  if (!session) redirect("/login");

  if (dataMode() === "supabase") {
    const candidate = await loadSupabaseCandidate(session.user.id, session.user.candidateId);
    if (!candidate) redirect(await homeForAsync(session.user));
    return { user: session.user, candidate };
  }

  const candidate = db().candidates.find((c) => c.id === session.user.candidateId);
  if (!candidate) redirect(homeFor(session.user));
  return { user: session.user, candidate };
}

export async function requirePlatformAdmin(): Promise<User> {
  const session = await getSessionUser();
  if (!session) redirect("/employers/login");
  if (session.user.platformRole !== "platform_admin") notFound();
  return session.user;
}

/** Matchbase Admin Portal. Only the reserved admin address is admitted. Everyone else gets a 404. */
export async function requirePortalAdmin(): Promise<User> {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (dataMode() === "supabase" && !isSolePortalEmail(session.user.email)) notFound();
  if (session.user.platformRole !== "portal_admin" || !portalHome(session.user)) notFound();
  return session.user;
}

/** Either admin console. Used for the shared private-beta switch. */
export async function requireAdmin(): Promise<User> {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.user.platformRole === "platform_admin") return session.user;
  if (session.user.platformRole === "portal_admin" && portalHome(session.user)) {
    if (dataMode() === "supabase" && !isSolePortalEmail(session.user.email)) notFound();
    return session.user;
  }
  notFound();
}

/** Sync home routing for demo mode (and callers that already know membership). */
export function homeFor(user: User): string {
  if (dataMode() === "supabase") {
    // Prefer flags on the user record; membership/employment checked asynchronously via homeForAsync.
    if (user.platformRole === "portal_admin") return portalHome(user) ?? "/login";
    if (user.platformRole === "platform_admin") return "/admin";
    if (user.candidateId) return "/candidate/dashboard";
    return "/app/hiring";
  }
  if (user.platformRole === "portal_admin") return portalHome(user) ?? "/login";
  if (user.platformRole === "platform_admin") return "/admin";
  // Members enter via authenticated product entry so entitlements can choose Hiring vs Teams.
  if (db().members.some((m) => m.userId === user.id)) return "/app/hiring";
  // Candidates always open Matchbase Hiring, even when they already belong to a team.
  if (user.candidateId) return "/candidate/dashboard";
  if ((db().employees ?? []).some((e) => e.userId === user.id && e.status === "active")) return "/app/teams";
  return "/signup";
}

/** Async home routing that checks memberships/employment under Supabase RLS. */
export async function homeForAsync(user: User): Promise<string> {
  if (dataMode() !== "supabase") return homeFor(user);
  if (user.platformRole === "portal_admin") return portalHome(user) ?? "/login";
  if (user.platformRole === "platform_admin") return "/admin";
  if (await supabaseUserHasOrgMembership(user.id)) {
    // Same destination /app/hiring would choose, without the extra redirect hop.
    const ctx = await getEmployerContext();
    if (!ctx) return "/app/hiring";
    const entitlements = orgProductEntitlements(ctx.org);
    const available = productsAvailableToMember({ entitlements, permissions: ctx.access.permissions });
    const preferred = resolvePreferredProduct(available, (await cookies()).get(PRODUCT_PREF_KEY)?.value);
    if (!available.includes("hiring")) {
      if (preferred === "teams" || available.includes("teams")) return PRODUCT_HOME.teams;
      return "/employer/settings";
    }
    return HIRING_IMPLEMENTATION_HOME;
  }
  if (user.candidateId) return "/candidate/dashboard";
  if (await supabaseUserHasEmployment(user.id)) return "/app/teams";
  return "/signup";
}
