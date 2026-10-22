import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { env } from "@/config/env";
import type { Candidate, Job, OrgMember, Organisation, Subscription, SubscriptionPlan, User } from "@/lib/domain/types";
import { getPlan, hasFeature, subscriptionGrantsAccess } from "@/lib/billing/plans";
import type { FeatureKey } from "@/lib/domain/types";
import { memberSeesJob, resolveAccess, type MemberAccess } from "@/lib/access/member-access";
import { db } from "@/server/demo/store";
import { SESSION_COOKIE, UNLOCK_COOKIE } from "./cookie-name";
import type { Permission } from "./permissions";

/**
 * Session handling for demo mode: an HMAC-signed, httpOnly cookie carrying
 * the user id and active organisation. In Supabase mode this module is backed
 * by Supabase Auth (see docs/ARCHITECTURE.md); the context helpers below keep
 * the same shape so pages and actions do not change.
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
}

export async function getSessionUser(): Promise<{ user: User; activeOrgId?: string; authTime?: number } | null> {
  const payload = decodeSession((await cookies()).get(SESSION_COOKIE)?.value);
  if (!payload) return null;
  const user = db().users.find((u) => u.id === payload.uid);
  return user ? { user, activeOrgId: payload.org, authTime: payload.at } : null;
}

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

export async function getEmployerContext(): Promise<EmployerContext | null> {
  const session = await getSessionUser();
  if (!session) return null;
  const state = db();
  const memberships = state.members
    .filter((m) => m.userId === session.user.id)
    .map((member) => ({ member, org: state.organisations.find((o) => o.id === member.orgId)! }))
    .filter((m) => m.org);
  if (memberships.length === 0) return null;
  const active = memberships.find((m) => m.org.id === session.activeOrgId) ?? memberships[0];
  const subscription = state.subscriptions.find((s) => s.orgId === active.org.id)!;
  // Entitlements come from the server-side subscription record, never the client.
  const lapsed = subscription?.provider === "mock" && subscription.cancelAtPeriodEnd && Date.parse(subscription.currentPeriodEnd) < Date.now();
  const effectivePlanId = subscription && !lapsed && subscriptionGrantsAccess(subscription.status) ? subscription.planId : "free";
  const plan = getPlan(state.plans, effectivePlanId);
  const access = resolveAccess(active.member, state.permissionSets);
  return {
    user: session.user,
    org: active.org,
    member: active.member,
    memberships,
    plan,
    subscription,
    access,
    can: (p) => access.permissions.includes(p),
    hasFeature: (f) => hasFeature(plan, f, state.plans).allowed,
  };
}

export async function requireEmployer(permission?: Permission): Promise<EmployerContext> {
  const ctx = await getEmployerContext();
  if (!ctx) {
    const session = await getSessionUser();
    redirect(session ? homeFor(session.user) : "/employers/login");
  }
  if (permission && !ctx.can(permission)) {
    throw new AuthorizationError(`Your access (${ctx.access.label}) doesn't include permission: ${permission}`);
  }
  return ctx;
}

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

/** Whether the member can see this job: tenant isolation, job assignment and locations. */
export function canSeeJob(ctx: EmployerContext, job: Job | undefined): job is Job {
  return !!job && job.orgId === ctx.org.id && memberSeesJob(ctx.access, ctx.member, job);
}

/** Job-level access. 404s rather than leaking existence. */
export function assertJobAccess(ctx: EmployerContext, job: Job | undefined): Job {
  if (!canSeeJob(ctx, job)) notFound();
  return job;
}

export function visibleJobs(ctx: EmployerContext): Job[] {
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

export function homeFor(user: User): string {
  if (user.platformRole === "platform_admin") return "/admin";
  if (db().members.some((m) => m.userId === user.id)) return "/employer/dashboard";
  if (user.candidateId) return "/candidate/dashboard";
  // Imported employees may have no applicant profile at all: their home is
  // My Job, never the signup page.
  if ((db().employees ?? []).some((e) => e.userId === user.id)) return "/candidate/employee";
  return "/signup";
}
