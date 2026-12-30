import "server-only";
import { randomUUID } from "node:crypto";
import { serviceClient } from "@/server/supabase/clients";

const EMAIL = "lolebayoce@gmail.com";
const NAME = "App Store Review";
const ORGANISATION = "Matchbase App Review";
const INDUSTRY = "Retail";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * Creates the App Store review employer and marks it verified by hand.
 * No ABN is recorded. Running it again updates that same account.
 */
export async function createReviewEmployer(password: string): Promise<{ status: "created" | "already_ready"; orgId: string }> {
  const sb = serviceClient();
  const now = new Date().toISOString();
  const reason =
    "Matchbase marked this App Store review employer verified by hand. No ABN was recorded and no Register lookup was used.";
  const verification = {
    reason,
    abr: { result: "unavailable", unavailableReason: "review_account" },
    identityCheck: { status: "passed", updatedAt: now, note: "Recorded by Matchbase for App Store review. No identity provider was used." },
    authorityCheck: { status: "passed", method: "staff_review", updatedAt: now, note: reason },
  };

  async function markVerified(orgId: string) {
    const { error } = await sb
      .from("organisations")
      .update({
        name: ORGANISATION,
        legal_name: ORGANISATION,
        trading_name: ORGANISATION,
        industry: INDUSTRY,
        abn: null,
        verification_status: "business_verified",
        verification_source: "manual",
        verification_checked_at: now,
        verification_summary: verification,
      })
      .eq("id", orgId);
    if (error) throw new Error(`Couldn't update the organisation: ${error.message}`);
  }

  async function ensureSubscription(orgId: string) {
    const { data, error: readError } = await sb.from("subscriptions").select("id").eq("org_id", orgId).maybeSingle();
    if (readError) throw new Error(`Couldn't read the plan: ${readError.message}`);
    if (data) return;
    const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const { error } = await sb.from("subscriptions").insert({
      id: newId("sub"),
      org_id: orgId,
      plan_id: "free",
      status: "active",
      provider: "mock",
      current_period_start: now,
      current_period_end: periodEnd,
      cancel_at_period_end: false,
    });
    if (error) throw new Error(`Couldn't start the free plan: ${error.message}`);
  }

  let userId: string | undefined;
  for (let page = 1; page <= 20 && !userId; page += 1) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`Couldn't look up the account: ${error.message}`);
    userId = data.users.find((user) => user.email?.toLowerCase() === EMAIL)?.id;
    if (data.users.length < 200) break;
  }

  if (!userId) {
    const { data, error } = await sb.auth.admin.createUser({
      email: EMAIL,
      password,
      email_confirm: true,
      user_metadata: { name: NAME },
    });
    if (error || !data.user) throw new Error(`Couldn't create the account: ${error?.message ?? "no user"}`);
    userId = data.user.id;
  } else {
    const { error } = await sb.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: { name: NAME },
    });
    if (error) throw new Error(`Couldn't update the account: ${error.message}`);
  }

  const { error: profileError } = await sb.from("profiles").upsert(
    { id: userId, email: EMAIL, name: NAME, is_demo: false },
    { onConflict: "id" },
  );
  if (profileError) throw new Error(`Couldn't save the profile: ${profileError.message}`);

  const { data: candidate, error: candidateError } = await sb.from("candidates").select("id").eq("user_id", userId).maybeSingle();
  if (candidateError) throw new Error(`Couldn't read the candidate profile: ${candidateError.message}`);
  if (candidate) throw new Error("That email already belongs to a job seeker account.");

  const { data: memberships, error: memberError } = await sb.from("org_members").select("org_id").eq("user_id", userId);
  if (memberError) throw new Error(`Couldn't read the organisation: ${memberError.message}`);
  const existingOrgId = memberships?.[0]?.org_id;
  if (existingOrgId) {
    await markVerified(String(existingOrgId));
    await ensureSubscription(String(existingOrgId));
    return { status: "already_ready", orgId: String(existingOrgId) };
  }

  const orgId = newId("org");
  const { error: orgError } = await sb.from("organisations").insert({
    id: orgId,
    name: ORGANISATION,
    slug: `matchbase-app-review-${orgId.slice(-6)}`,
    industry: INDUSTRY,
    headquarters: "",
    settings: {
      defaultCurrency: "AUD",
      timezone: "Australia/Sydney",
      clarificationAutopilot: true,
      clarificationResponseDays: 4,
      clarificationMaxReminders: 2,
      pipelineStages: [
        { id: "applied", label: "Applied", sensitive: false },
        { id: "screening", label: "Screening", sensitive: false },
        { id: "clarification", label: "Clarification requested", sensitive: false },
        { id: "ready_for_review", label: "Ready for review", sensitive: false },
        { id: "shortlisted", label: "Shortlisted", sensitive: false },
        { id: "interview", label: "Interview", sensitive: false },
        { id: "offer", label: "Offer", sensitive: true },
        { id: "hired", label: "Hired", sensitive: true },
        { id: "closed", label: "Closed / not progressing", sensitive: true },
      ],
      workplaceIndustryId: "retail",
      unpaidMealMinutes: 30,
    },
    is_demo: false,
    created_at: now,
    abn: null,
    legal_name: ORGANISATION,
    trading_name: ORGANISATION,
    verification_status: "business_verified",
    verification_source: "manual",
    verification_checked_at: now,
    verification_summary: verification,
  });
  if (orgError) throw new Error(`Couldn't create the organisation: ${orgError.message}`);

  const { error: ownerError } = await sb.from("org_members").insert({
    id: newId("mem"),
    org_id: orgId,
    user_id: userId,
    role: "owner",
    title: "Owner",
    assigned_job_ids: [],
    joined_at: now,
  });
  if (ownerError) throw new Error(`Couldn't add the owner: ${ownerError.message}`);

  await ensureSubscription(orgId);
  return { status: "created", orgId };
}
