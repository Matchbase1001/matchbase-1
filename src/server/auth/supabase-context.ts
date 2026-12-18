import "server-only";
import { attachPasscodes } from "@/server/db/team-store";
import { currentBearer } from "@/server/auth/bearer";
import { unstable_rethrow } from "next/navigation";
import type { Candidate, ConsentEvent, OrgMember, Organisation, PermissionSet, Subscription, User } from "@/lib/domain/types";
import { mapCandidateRow } from "@/lib/hiring/hiring-map";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { acceptedPlatformRole } from "@/server/auth/supabase-oauth";
import { userClient } from "@/server/supabase/clients";
import { StorageError } from "@/server/db/errors";

function toCamelKey(key: string): string {
  return key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

function rowToCamel<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[toCamelKey(k)] = v;
  return out as T;
}

const DEFAULT_ORG_SETTINGS = {
  defaultCurrency: "AUD",
  timezone: "Australia/Sydney",
  clarificationAutopilot: true,
  clarificationResponseDays: 5,
  clarificationMaxReminders: 2,
  pipelineStages: DEFAULT_PIPELINE,
};

/**
 * Builds the app's verification record from the organisation's columns. The
 * table stores status, source and time as columns and the rest (reason, ABR
 * result, checked ABN, verification application) in verification_summary.
 */
function mapOrgVerification(row: Record<string, unknown>): Organisation["verification"] {
  if (row.verification && typeof row.verification === "object") return row.verification as Organisation["verification"];
  if (!row.verification_status) return undefined;
  const summary = row.verification_summary && typeof row.verification_summary === "object" ? (row.verification_summary as Record<string, unknown>) : {};
  const clean = Object.fromEntries(Object.entries(summary).filter(([, v]) => v !== null && v !== undefined));
  return {
    ...clean,
    status: row.verification_status as NonNullable<Organisation["verification"]>["status"],
    source: (row.verification_source as NonNullable<Organisation["verification"]>["source"]) ?? "manual",
    checkedAt: row.verification_checked_at ? String(row.verification_checked_at) : String(row.created_at ?? new Date(0).toISOString()),
  } as Organisation["verification"];
}

export function mapOrganisation(row: Record<string, unknown>, planId: Organisation["planId"] = "free"): Organisation {
  const camel = rowToCamel<Organisation & { createdAt?: string; isDemo?: boolean }>(row);
  const settings = camel.settings && typeof camel.settings === "object" ? { ...DEFAULT_ORG_SETTINGS, ...(camel.settings as object) } : DEFAULT_ORG_SETTINGS;
  return {
    id: String(camel.id),
    name: String(camel.name ?? ""),
    slug: String(camel.slug ?? ""),
    industry: String(camel.industry ?? ""),
    headquarters: String(camel.headquarters ?? ""),
    planId,
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    isDemo: Boolean(camel.isDemo),
    settings: settings as Organisation["settings"],
    abn: camel.abn,
    legalName: camel.legalName,
    tradingName: camel.tradingName,
    workplaces: camel.workplaces,
    verification: mapOrgVerification(row),
    suspendedAt: camel.suspendedAt,
    suspendedReason: camel.suspendedReason,
  };
}

export function mapMember(row: Record<string, unknown>): OrgMember {
  const camel = rowToCamel<OrgMember & { assignedJobIds?: string[]; joinedAt?: string }>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    userId: String(camel.userId),
    role: camel.role,
    title: String(camel.title ?? ""),
    assignedJobIds: Array.isArray(camel.assignedJobIds) ? camel.assignedJobIds : [],
    joinedAt: String(camel.joinedAt ?? new Date(0).toISOString()),
    permissionSetId: camel.permissionSetId,
    locations: camel.locations === null || camel.locations === undefined ? undefined : (camel.locations as OrgMember["locations"]),
    authorisedRepresentative: camel.authorisedRepresentative,
    phone: camel.phone,
    legalName: camel.legalName,
  };
}

export function mapPermissionSet(row: Record<string, unknown>): PermissionSet {
  const camel = rowToCamel<PermissionSet>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    name: String(camel.name ?? ""),
    description: String(camel.description ?? ""),
    level: camel.level ?? "standard",
    permissions: Array.isArray(camel.permissions) ? camel.permissions.map(String) : [],
    assignedJobsOnly: Boolean(camel.assignedJobsOnly),
    builtIn: camel.builtIn,
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
  };
}

function mapSubscription(row: Record<string, unknown>): Subscription {
  const camel = rowToCamel<Subscription>(row);
  return {
    id: String(camel.id),
    orgId: String(camel.orgId),
    planId: camel.planId ?? "free",
    status: camel.status ?? "canceled",
    provider: camel.provider ?? "stripe",
    currentPeriodStart: String(camel.currentPeriodStart ?? new Date(0).toISOString()),
    currentPeriodEnd: String(camel.currentPeriodEnd ?? new Date(0).toISOString()),
    cancelAtPeriodEnd: Boolean(camel.cancelAtPeriodEnd),
    trialEndsAt: camel.trialEndsAt,
    stripeCustomerId: camel.stripeCustomerId,
    stripeSubscriptionId: camel.stripeSubscriptionId,
  };
}

function mapUser(profile: Record<string, unknown>, candidateId?: string): User {
  const camel = rowToCamel<User & { platformRole?: string; createdAt?: string; isDemo?: boolean }>(profile);
  return {
    id: String(camel.id),
    email: String(camel.email ?? ""),
    name: String(camel.name ?? ""),
    platformRole: acceptedPlatformRole(String(camel.email ?? ""), camel.platformRole),
    mustChangePassword: Boolean(camel.mustChangePassword),
    candidateId,
    createdAt: String(camel.createdAt ?? new Date(0).toISOString()),
    isDemo: Boolean(camel.isDemo),
  };
}

/**
 * Resolve the signed-in user from Supabase Auth + profiles (RLS via userClient).
 * Fails closed: no auth user or missing profile → null. Never reads the demo store.
 */
export async function loadSupabaseSessionUser(): Promise<{
  user: User;
  authTime?: number;
} | null> {
  let sb;
  try {
    sb = await userClient();
  } catch (err) {
    // cookies() throws a framework bailout while a route is prerendered. Wrapping it
    // hides that signal and fails the build instead of rendering the route per request.
    unstable_rethrow(err);
    throw new StorageError(err instanceof Error ? err.message : "Supabase client is unavailable", "unavailable", { cause: err });
  }

  const bearer = currentBearer();
  if (bearer && !bearer.token) return null;
  const { data: authData, error: authError } = bearer ? await sb.auth.getUser(bearer.token!) : await sb.auth.getUser();
  if (authError || !authData.user) return null;

  const { data: profile, error: profileError } = await sb.from("profiles").select("*").eq("id", authData.user.id).maybeSingle();
  if (profileError) {
    throw new StorageError(`Failed to load profile: ${profileError.message}`, "unavailable", { cause: profileError });
  }
  if (!profile) return null;

  const { data: candidate } = await sb.from("candidates").select("id").eq("user_id", authData.user.id).maybeSingle();

  const lastSignIn = authData.user.last_sign_in_at ?? authData.user.created_at;
  const authTime = lastSignIn ? Math.floor(new Date(lastSignIn).getTime() / 1000) : undefined;

  return {
    user: mapUser(profile as Record<string, unknown>, candidate?.id ? String(candidate.id) : undefined),
    authTime,
  };
}

export async function loadSupabaseEmployerMemberships(userId: string): Promise<{
  memberships: { org: Organisation; member: OrgMember }[];
  permissionSets: PermissionSet[];
  subscriptionsByOrg: Map<string, Subscription>;
}> {
  let sb;
  try {
    sb = await userClient();
  } catch (err) {
    unstable_rethrow(err);
    throw new StorageError(err instanceof Error ? err.message : "Supabase client is unavailable", "unavailable", { cause: err });
  }

  const { data: memberRows, error: memberError } = await sb.from("org_members").select("*").eq("user_id", userId);
  if (memberError) {
    throw new StorageError(`Failed to load memberships: ${memberError.message}`, "unavailable", { cause: memberError });
  }
  const members = (memberRows ?? []).map((r) => mapMember(r as Record<string, unknown>));
  // The signed-in person's own passcode state, for unlocking team and billing areas.
  await attachPasscodes(members);
  if (members.length === 0) {
    return { memberships: [], permissionSets: [], subscriptionsByOrg: new Map() };
  }

  const orgIds = [...new Set(members.map((m) => m.orgId))];
  const [{ data: orgs, error: orgError }, { data: sets, error: setError }, { data: subs, error: subError }, { data: workplaces, error: wpError }] = await Promise.all([
    sb.from("organisations").select("*").in("id", orgIds),
    sb.from("permission_sets").select("*").in("org_id", orgIds),
    sb.from("subscriptions").select("*").in("org_id", orgIds),
    sb.from("org_workplaces").select("id, org_id, label").in("org_id", orgIds),
  ]);

  if (orgError) throw new StorageError(`Failed to load organisations: ${orgError.message}`, "unavailable", { cause: orgError });
  if (setError) throw new StorageError(`Failed to load permission sets: ${setError.message}`, "unavailable", { cause: setError });
  if (subError) throw new StorageError(`Failed to load subscriptions: ${subError.message}`, "unavailable", { cause: subError });
  if (wpError) throw new StorageError(`Failed to load workplaces: ${wpError.message}`, "unavailable", { cause: wpError });

  const subscriptionsByOrg = new Map<string, Subscription>();
  for (const row of subs ?? []) {
    const sub = mapSubscription(row as Record<string, unknown>);
    subscriptionsByOrg.set(sub.orgId, sub);
  }

  const workplacesByOrg = new Map<string, { id: string; label: string }[]>();
  for (const row of workplaces ?? []) {
    const orgId = String((row as { org_id: string }).org_id);
    const list = workplacesByOrg.get(orgId) ?? [];
    list.push({ id: String((row as { id: string }).id), label: String((row as { label: string }).label) });
    workplacesByOrg.set(orgId, list);
  }

  const orgById = new Map<string, Organisation>();
  for (const row of orgs ?? []) {
    const raw = row as Record<string, unknown>;
    const id = String(raw.id);
    const planId = subscriptionsByOrg.get(id)?.planId ?? "free";
    const org = mapOrganisation(raw, planId);
    org.workplaces = workplacesByOrg.get(id) ?? [];
    orgById.set(id, org);
  }

  const memberships = members
    .map((member) => {
      const org = orgById.get(member.orgId);
      return org ? { member, org } : null;
    })
    .filter((m): m is { member: OrgMember; org: Organisation } => !!m);

  const permissionSets = (sets ?? []).map((r) => mapPermissionSet(r as Record<string, unknown>));
  return { memberships, permissionSets, subscriptionsByOrg };
}

export async function loadSupabaseCandidate(userId: string, candidateId?: string): Promise<Candidate | null> {
  let sb;
  try {
    sb = await userClient();
  } catch (err) {
    unstable_rethrow(err);
    throw new StorageError(err instanceof Error ? err.message : "Supabase client is unavailable", "unavailable", { cause: err });
  }

  let query = sb.from("candidates").select("*");
  query = candidateId ? query.eq("id", candidateId) : query.eq("user_id", userId);
  const { data, error } = await query.maybeSingle();
  if (error) throw new StorageError(`Failed to load candidate: ${error.message}`, "unavailable", { cause: error });
  if (!data) return null;
  const candidate = mapCandidateRow(data as Record<string, unknown>);
  const [resume, photo, consents] = await Promise.all([
    sb.from("candidate_resumes").select("*").eq("candidate_id", candidate.id).maybeSingle(),
    sb.from("candidate_photos").select("*").eq("candidate_id", candidate.id).maybeSingle(),
    sb.from("consent_events").select("id, type, granted, context, at").eq("candidate_id", candidate.id).order("at", { ascending: true }),
  ]);
  if (resume.error) throw new StorageError(`Failed to load resume: ${resume.error.message}`, "unavailable", { cause: resume.error });
  if (photo.error) throw new StorageError(`Failed to load photo: ${photo.error.message}`, "unavailable", { cause: photo.error });
  if (consents.error) throw new StorageError(`Failed to load consents: ${consents.error.message}`, "unavailable", { cause: consents.error });
  if (resume.data) {
    const row = resume.data as Record<string, unknown>;
    candidate.resume = {
      id: String(row.id),
      kind: "resume",
      fileName: String(row.file_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      storageKey: String(row.storage_key),
      uploadedAt: String(row.uploaded_at),
    };
  }
  if (photo.data) {
    const row = photo.data as Record<string, unknown>;
    const mime = row.mime_type === "image/png" || row.mime_type === "image/webp" ? row.mime_type : "image/jpeg";
    candidate.photo = {
      storageKey: String(row.storage_key),
      mimeType: mime,
      sizeBytes: Number(row.size_bytes),
      uploadedAt: String(row.uploaded_at),
    };
  }
  candidate.consents = (consents.data ?? []).map((row) => ({
    id: String(row.id),
    type: row.type as ConsentEvent["type"],
    granted: Boolean(row.granted),
    context: String(row.context ?? ""),
    at: String(row.at),
  }));
  return candidate;
}

export async function supabaseUserHasOrgMembership(userId: string): Promise<boolean> {
  const sb = await userClient();
  const { data, error } = await sb.from("org_members").select("id").eq("user_id", userId).limit(1);
  if (error) throw new StorageError(`Failed to check memberships: ${error.message}`, "unavailable", { cause: error });
  return (data?.length ?? 0) > 0;
}

export async function supabaseUserHasEmployment(userId: string): Promise<boolean> {
  const sb = await userClient();
  const { data, error } = await sb.from("employees").select("id").eq("user_id", userId).limit(1);
  if (error) throw new StorageError(`Failed to check employment: ${error.message}`, "unavailable", { cause: error });
  return (data?.length ?? 0) > 0;
}

export async function signOutSupabaseAuth(): Promise<void> {
  try {
    const sb = await userClient();
    await sb.auth.signOut({ scope: "global" });
  } catch (err) {
    unstable_rethrow(err);
    // Best-effort; the Matchbase cookie is cleared by the caller.
  }
}
