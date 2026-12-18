import "server-only";
import { randomUUID } from "node:crypto";
import { serviceClient } from "@/server/supabase/clients";

const EMAIL = "melbourne@dukpop.com.au";
const NAME = "Andy Kang";
const ORGANISATION = "Down Under Korea PTY LTD";
const LEGAL_NAME = "DOWN UNDER KOREA PTY LTD";
const TRADING_NAME = "DOWN UNDER KPOP";
const ABN = "17697291642";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * Creates the one beta employer and marks it verified by hand.
 * The Register was unavailable, so this does not claim a live ABN lookup.
 * Running it again updates that same account instead of opening a second one.
 */
export async function createBetaEmployer(password: string): Promise<{ status: "created" | "already_ready"; orgId: string }> {
  const sb = serviceClient();
  const now = new Date().toISOString();
  const reason =
    "Matchbase confirmed Down Under Korea for the beta while the Australian Business Register lookup was unavailable. The ABN was recorded from the business details. This is not a live Register check.";
  const verification = {
    reason,
    checkedAbn: ABN,
    confirmedName: LEGAL_NAME,
    abr: { result: "unavailable", unavailableReason: "not_configured" },
    identityCheck: { status: "passed", updatedAt: now, note: "Recorded by Matchbase for the beta employer. No identity provider was used." },
    authorityCheck: { status: "passed", method: "staff_review", updatedAt: now, note: reason },
  };

  async function markVerified(orgId: string) {
    const { error } = await sb
      .from("organisations")
      .update({
        name: ORGANISATION,
        legal_name: LEGAL_NAME,
        trading_name: TRADING_NAME,
        industry: "Retail",
        abn: ABN,
        verification_status: "business_verified",
        verification_source: "manual",
        verification_checked_at: now,
        verification_summary: verification,
      })
      .eq("id", orgId);
    if (error) throw new Error(`Couldn't update the organisation: ${error.message}`);
  }

  async function ensureFreePlan() {
    const { error } = await sb.from("subscription_plans").upsert(
      {
        id: "free",
        name: "Free",
        price_monthly: 0,
        currency: "USD",
        limits: { activeJobs: 1, applicationsPerMonth: 50, seats: 2 },
        features: ["csv_import"],
        highlights: [
          "1 active job",
          "50 applications / month",
          "Basic application forms",
          "Basic candidate dashboard",
          "Basic filtering",
        ],
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(`Couldn't save the free plan: ${error.message}`);
  }

  async function ensureSubscription(orgId: string) {
    await ensureFreePlan();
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
  }

  const { error: profileError } = await sb.from("profiles").upsert(
    { id: userId, email: EMAIL, name: NAME, is_demo: false },
    { onConflict: "id" },
  );
  if (profileError) throw new Error(`Couldn't save the profile: ${profileError.message}`);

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
    slug: `down-under-korea-${orgId.slice(-6)}`,
    industry: "Retail",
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
    abn: ABN,
    legal_name: LEGAL_NAME,
    trading_name: TRADING_NAME,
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
