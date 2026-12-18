import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { DemoPersona, DemoPersonaId, DemoPersonasResponse, MeResponse, NotificationItem, NotificationLink, NotificationsResponse, OkResponse, SessionResponse } from "@/lib/api/contracts";
import { env } from "@/config/env";
import { ORG_ROLE_LABELS } from "@/lib/domain/labels";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";
import { revokeDemoToken, withBearer } from "@/server/auth/bearer";
import { verifyPassword } from "@/server/auth/password";
import { getEmployerContext, getSessionUser, issueDemoSessionToken, type EmployerContext } from "@/server/auth/session";
import { dataMode, getNotificationsRepo } from "@/server/db";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import { rateLimit } from "@/server/util/rate-limit";
import { ApiError, notFound, parseBody, parseQuery } from "../http";
import { route, type ApiContext } from "../router";

const live = () => dataMode() !== "demo";

/** A Supabase client that holds nothing between requests, for password sign-in and token refresh. */
function authClient() {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) throw new ApiError(503, "internal", "Sign-in is not configured on this server.");
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function capabilities(ctx: EmployerContext) {
  return {
    viewApplications: ctx.can("applications:view"),
    moveStage: ctx.can("applications:move"),
    moveSensitiveStage: ctx.can("applications:move_sensitive"),
    shortlist: ctx.can("applications:move"),
    sendClarifications: ctx.can("clarifications:send"),
    writeNotes: ctx.can("notes:write"),
    manageInterviews: ctx.can("interviews:manage"),
  };
}

/** Builds the `me` payload for whichever session is active in the current bearer scope. */
async function currentMe(): Promise<MeResponse> {
  const session = await getSessionUser();
  if (!session) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
  const { user } = session;
  const ctx = await getEmployerContext();
  const candidate = user.candidateId ? { id: user.candidateId } : undefined;
  const memberships = (ctx?.memberships ?? []).map((m) => ({ orgId: m.org.id, orgName: m.org.name, role: m.member.role, roleLabel: ORG_ROLE_LABELS[m.member.role], isDemo: m.org.isDemo }));
  return {
    user: { id: user.id, name: user.name, email: user.email, isDemo: user.isDemo },
    modes: [...(ctx ? (["employer"] as const) : []), ...(candidate ? (["candidate"] as const) : [])],
    candidateId: candidate?.id ?? null,
    activeOrg: ctx
      ? {
          orgId: ctx.org.id,
          orgName: ctx.org.name,
          role: ctx.member.role,
          roleLabel: ORG_ROLE_LABELS[ctx.member.role],
          isDemo: ctx.org.isDemo,
          title: ctx.member.title,
          planName: ctx.plan.name,
          can: capabilities(ctx),
        }
      : null,
    memberships,
    platformAdmin: user.platformRole === "platform_admin",
    dataMode: live() ? "live" : "demo",
  };
}

async function meFor(token: string, orgId?: string) {
  return withBearer({ token, orgId }, currentMe);
}

function tooMany(retryAfterMs: number) {
  const seconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
  return new ApiError(429, "rate_limited", "Too many sign-in attempts. Please wait a few minutes and try again.", undefined, { "Retry-After": String(seconds) });
}

const loginSchema = z.object({
  email: z.email("Enter a valid email address").max(200),
  password: z.string().min(1, "Enter your password").max(200),
});

/**
 * Email and password sign-in. Live mode signs in with Supabase Auth and hands
 * the app its access and refresh tokens; demo mode issues a signed demo token.
 */
async function login(c: ApiContext): Promise<SessionResponse> {
  const { email, password } = await parseBody(c.req, loginSchema);
  const perIp = rateLimit(`api-login-ip:${c.ip}`, 30, 10 * 60_000);
  if (!perIp.ok) throw tooMany(perIp.retryAfterMs);
  const perEmail = rateLimit(`api-login:${email.toLowerCase()}`, 8, 10 * 60_000);
  if (!perEmail.ok) throw tooMany(perEmail.retryAfterMs);
  const wrong = new ApiError(401, "unauthenticated", "That email and password combination didn't match an account.");
  if (live()) {
    const { data, error } = await authClient().auth.signInWithPassword({ email, password });
    if (error || !data.session) throw wrong;
    const s = data.session;
    return { token: s.access_token, refreshToken: s.refresh_token, expiresAt: new Date((s.expires_at ?? 0) * 1000).toISOString(), me: await meFor(s.access_token) };
  }
  const state = db();
  const user = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  const cred = user && state.credentials.find((x) => x.userId === user.id);
  if (!user || !cred || !verifyPassword(password, cred.passwordHash)) throw wrong;
  const issued = issueDemoSessionToken(user.id);
  return { ...issued, me: await meFor(issued.token) };
}

const refreshSchema = z.object({ refreshToken: z.string().min(10).max(4096) });

/** Live mode: exchanges a refresh token for a new access token. Demo tokens last seven days and are not refreshed. */
async function refresh(c: ApiContext): Promise<SessionResponse> {
  if (!live()) throw new ApiError(400, "bad_request", "Demo sessions are not refreshed. Sign in again.");
  const { refreshToken } = await parseBody(c.req, refreshSchema);
  const { data, error } = await authClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error || !data.session) throw new ApiError(401, "unauthenticated", "Your session has ended. Sign in again.");
  const s = data.session;
  return { token: s.access_token, refreshToken: s.refresh_token, expiresAt: new Date((s.expires_at ?? 0) * 1000).toISOString(), me: await meFor(s.access_token) };
}

const PERSONA_INFO: Record<DemoPersonaId, Omit<DemoPersona, "id"> & { userId: string; orgId?: string }> = {
  owner: {
    userId: DEMO_IDS.maya,
    orgId: DEMO_IDS.northwind,
    name: "Maya Chen",
    role: "Owner · Northwind Collective",
    description: "Business plan. Sees every job, can send clarifications and move candidates to offer.",
    mode: "employer",
  },
  recruiter: {
    userId: DEMO_IDS.daniel,
    orgId: DEMO_IDS.northwind,
    name: "Daniel Okafor",
    role: "Recruiter · Northwind Collective",
    description: "Reviews applicants, sends clarifications and schedules interviews.",
    mode: "employer",
  },
  hiring_manager: {
    userId: DEMO_IDS.priya,
    orgId: DEMO_IDS.northwind,
    name: "Priya Raman",
    role: "Hiring manager · Northwind Collective",
    description: "Only sees jobs she's assigned to. Can't send clarifications or make offers.",
    mode: "employer",
  },
  candidate: { userId: DEMO_IDS.sam, name: "Jonah Kim", role: "Candidate", description: "Retail & café all-rounder with applications, an interview and an invitation.", mode: "candidate" },
};

function requireDemo() {
  if (live()) throw new ApiError(403, "demo_disabled", "Demo sign-in is disabled outside demo mode.");
}

async function demoPersonas(): Promise<DemoPersonasResponse> {
  requireDemo();
  return {
    personas: (Object.keys(PERSONA_INFO) as DemoPersonaId[]).map((id) => {
      const { name, role, description, mode } = PERSONA_INFO[id];
      return { id, name, role, description, mode };
    }),
    notice: "Demo personas use fictional people and organisations from the local demo dataset.",
  };
}

const demoLoginSchema = z.object({ persona: z.enum(["owner", "recruiter", "hiring_manager", "candidate"]) });

async function demoLogin(c: ApiContext): Promise<SessionResponse> {
  requireDemo();
  const { persona } = await parseBody(c.req, demoLoginSchema);
  const p = PERSONA_INFO[persona];
  if (!db().users.some((u) => u.id === p.userId)) throw new ApiError(409, "conflict", "Demo persona is missing from the demo data. Reset the demo data and try again.");
  const issued = issueDemoSessionToken(p.userId, p.orgId);
  return { ...issued, me: await meFor(issued.token, p.orgId) };
}

/** Ends this device's session. Live mode revokes the Supabase session behind the access token. */
async function logout(c: ApiContext): Promise<OkResponse> {
  if (live() && c.token) {
    const { error } = await serviceClient().auth.admin.signOut(c.token, "local");
    if (error) console.warn("[api] Supabase sign-out did not complete", error.message);
  } else if (c.token) {
    revokeDemoToken(c.token);
  }
  return { ok: true };
}

const switchOrgSchema = z.object({ orgId: z.string().min(1).max(64) });

/** Checks membership and returns the profile for that organisation. The app then sends it as X-Matchbase-Org. */
async function switchOrg(c: ApiContext): Promise<SessionResponse> {
  const { orgId } = await parseBody(c.req, switchOrgSchema);
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.memberships.some((m) => m.org.id === orgId)) throw new ApiError(403, "forbidden", "You are not a member of that organisation.");
  const token = c.token!;
  if (live()) return { token, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), me: await meFor(token, orgId) };
  revokeDemoToken(token);
  const issued = issueDemoSessionToken(ctx.user.id, orgId);
  return { ...issued, me: await meFor(issued.token, orgId) };
}

// ---------------------------------------------------------------------------
// Notifications (both modes; scoped to the signed-in user)
// ---------------------------------------------------------------------------

function linkFor(href?: string): NotificationLink | null {
  if (!href) return null;
  const app = /^\/employer\/candidates\/([A-Za-z0-9_-]+)/.exec(href);
  if (app) return { screen: "employer.application", id: app[1] };
  if (href.startsWith("/employer/interviews")) return { screen: "employer.interviews" };
  if (href.startsWith("/candidate/messages") || href.startsWith("/candidate/invitations")) return { screen: "candidate.inbox" };
  if (href.startsWith("/candidate/applications")) return { screen: "candidate.applications" };
  return null;
}

const notificationsQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(30) });

async function listNotifications(c: ApiContext): Promise<NotificationsResponse> {
  const { limit } = parseQuery(c.query, notificationsQuery);
  const session = (await getSessionUser())!;
  const mine = await getNotificationsRepo().listNotificationsForUser(session.user.id, 200);
  const items: NotificationItem[] = mine.slice(0, limit).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body, createdAt: n.createdAt, read: !!n.readAt, link: linkFor(n.href) }));
  return { items, unread: mine.filter((n) => !n.readAt).length, channelNote: "In-app notifications only. Email and push delivery aren't configured." };
}

async function readNotification(c: ApiContext): Promise<OkResponse> {
  const session = (await getSessionUser())!;
  const mine = await getNotificationsRepo().listNotificationsForUser(session.user.id, 500);
  if (!mine.some((n) => n.id === c.params.id)) throw notFound("Notification not found.");
  await markNotificationRead(c.params.id);
  return { ok: true };
}

async function readAllNotifications(): Promise<OkResponse> {
  await markAllNotificationsRead();
  return { ok: true };
}

export const authRoutes = [
  route("POST", "/auth/login", login, { public: true }),
  route("POST", "/auth/refresh", refresh, { public: true }),
  route("GET", "/auth/demo-personas", demoPersonas, { public: true }),
  route("POST", "/auth/demo-login", demoLogin, { public: true }),
  route("POST", "/auth/logout", logout),
  route("GET", "/me", () => currentMe()),
  route("POST", "/me/active-org", switchOrg),
  route("GET", "/notifications", listNotifications),
  route("POST", "/notifications/read-all", readAllNotifications),
  route("POST", "/notifications/:id/read", readNotification),
];
