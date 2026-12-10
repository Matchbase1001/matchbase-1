import "server-only";
import type { DecideOutcome } from "@/lib/abn/decide";
import { workplaceIndustryById } from "@/lib/workforce/industry-awards";
import { DEFAULT_PIPELINE } from "@/lib/domain/labels";
import { emptyAvailability } from "@/lib/domain/time";
import type { User } from "@/lib/domain/types";
import { StorageError } from "@/server/db/errors";
import { newId } from "@/server/util/ids";
import { serviceClient, userClient } from "@/server/supabase/clients";
import type { OAuthProvider } from "@/server/auth/oidc";

export type BootstrapAccountInput = {
  accountType: "employer" | "candidate";
  name: string;
  email: string;
  /** Password signup only. OAuth uses Auth identity already established. */
  password?: string;
  organisation?: string;
  tradingName?: string;
  workplace?: string;
  industry?: string;
  business?: Extract<DecideOutcome, { ok: true }>;
  /** When completing OAuth after Auth already created the user. */
  existingAuthUserId?: string;
  identity?: { provider: OAuthProvider; subject: string };
};

export type BootstrapAccountResult = {
  user: User;
  orgId?: string;
};

/**
 * Create Auth user + profiles + org/candidate linkage under APP_DATA_MODE=supabase.
 * Uses service role for bootstrap inserts (RLS would block pre-membership org create).
 * Idempotent on email: if Auth user already exists with a profile, fails clearly
 * (caller should sign in). Never writes the demo store.
 */
export async function bootstrapSupabaseAccount(input: BootstrapAccountInput): Promise<BootstrapAccountResult> {
  const email = input.email.trim().toLowerCase();
  const service = (() => {
    try {
      return serviceClient();
    } catch (err) {
      throw new StorageError(
        err instanceof Error ? err.message : "Supabase service client unavailable",
        "not_configured",
        { cause: err },
      );
    }
  })();

  let authUserId = input.existingAuthUserId;

  if (!authUserId) {
    if (!input.password) {
      throw new StorageError("Password is required to create a new Auth user.", "unavailable");
    }
    const { data, error } = await service.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.name },
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        throw new StorageError("An account with this email already exists. Try signing in.", "conflict", {
          cause: error,
        });
      }
      throw new StorageError(`Auth signup failed: ${error.message}`, "unavailable", { cause: error });
    }
    if (!data.user) throw new StorageError("Auth signup returned no user.", "unavailable");
    authUserId = data.user.id;
  }

  const now = new Date().toISOString();

  // Password signup creates the profile. Google signup already has one from the
  // auth.users trigger. An existing profile is not rewritten except for the
  // name a new person confirms before they have a candidate or membership.
  if (input.existingAuthUserId) {
    const kept = await keepExistingOAuthProfile(service, authUserId, input);
    if (kept) return kept;
  } else {
    const { error: profileErr } = await service.from("profiles").upsert(
      {
        id: authUserId,
        email,
        name: input.name,
        is_demo: false,
        created_at: now,
      },
      { onConflict: "id" },
    );
    if (profileErr) {
      throw new StorageError(`Failed to upsert profile: ${profileErr.message}`, "unavailable", { cause: profileErr });
    }
  }

  const user: User = {
    id: authUserId,
    email,
    name: input.name,
    createdAt: now,
    isDemo: false,
  };

  let orgId: string | undefined;

  if (input.accountType === "employer") {
    const orgSlugBase =
      (input.organisation ?? "org")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "")
        .slice(0, 40) || "org";
    orgId = newId("org");
    const slug = `${orgSlugBase}-${orgId.slice(-6)}`;
    const chosen = workplaceIndustryById(input.industry);
    const settings = {
      defaultCurrency: "AUD",
      timezone: "Australia/Sydney",
      clarificationAutopilot: true,
      clarificationResponseDays: 4,
      clarificationMaxReminders: 2,
      pipelineStages: DEFAULT_PIPELINE,
      ...(chosen
        ? {
            workplaceIndustryId: chosen.id,
            ...(chosen.mealMax != null && chosen.mealMin != null ? { unpaidMealMinutes: chosen.mealMin } : {}),
          }
        : {}),
    };
    const verification = input.business?.verification;
    const { error: orgErr } = await service.from("organisations").insert({
      id: orgId,
      name: input.organisation!,
      slug,
      industry: chosen?.label ?? "Not specified",
      headquarters: "",
      settings,
      is_demo: false,
      created_at: now,
      // Exclusive ABN is never assigned at signup — only after authority verification.
      abn: null,
      legal_name: input.business?.legalName ?? null,
      trading_name: input.tradingName ?? null,
      verification_status: verification?.status ?? "unverified",
      verification_source: verification?.source ?? "manual",
      verification_checked_at: verification?.checkedAt ?? null,
      verification_summary: verification
        ? {
            reason: verification.reason ?? null,
            abr: verification.abr ?? null,
            checkedAbn: verification.checkedAbn ?? null,
          }
        : {},
    });
    if (orgErr) {
      throw new StorageError(`Failed to create organisation: ${orgErr.message}`, "unavailable", { cause: orgErr });
    }

    if (input.workplace) {
      const wpId = newId("wp");
      const { error: wpErr } = await service.from("org_workplaces").insert({
        id: wpId,
        org_id: orgId,
        label: input.workplace,
      });
      if (wpErr) {
        throw new StorageError(`Failed to create workplace: ${wpErr.message}`, "unavailable", { cause: wpErr });
      }
    }

    const memberId = newId("mem");
    const { error: memErr } = await service.from("org_members").insert({
      id: memberId,
      org_id: orgId,
      user_id: authUserId,
      role: "owner",
      title: "Owner",
      assigned_job_ids: [],
      joined_at: now,
    });
    if (memErr) {
      throw new StorageError(`Failed to create org membership: ${memErr.message}`, "unavailable", { cause: memErr });
    }

    const periodEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const { error: subErr } = await service.from("subscriptions").insert({
      id: newId("sub"),
      org_id: orgId,
      plan_id: "free",
      status: "active",
      provider: "mock",
      current_period_start: now,
      current_period_end: periodEnd,
      cancel_at_period_end: false,
    });
    if (subErr) {
      throw new StorageError(`Failed to create subscription: ${subErr.message}`, "unavailable", { cause: subErr });
    }

    if (input.business?.createClaim && verification?.checkedAbn) {
      const { error: claimErr } = await service.from("organisation_claims").insert({
        id: newId("oclaim"),
        workspace_org_id: orgId,
        claimant_user_id: authUserId,
        checked_abn: verification.checkedAbn,
        submitted_name: input.organisation!,
        trading_name: input.tradingName ?? null,
        status: "pending",
        reason: verification.reason ?? null,
        created_at: now,
        updated_at: now,
      });
      if (claimErr) {
        throw new StorageError(`Failed to create organisation claim: ${claimErr.message}`, "unavailable", {
          cause: claimErr,
        });
      }
    }
  } else {
    const candidateId = newId("cand");
    const { error: candErr } = await service.from("candidates").insert({
      id: candidateId,
      user_id: authUserId,
      full_name: input.name,
      preferred_name: input.name.split(" ")[0] ?? input.name,
      email,
      location: { lat: -33.8688, lng: 151.2093, label: "Not set", city: "", country: "" },
      headline: "",
      summary: "",
      search_status: "actively_looking",
      experience: [],
      skills: [],
      education: [],
      interests: [],
      qualifications: [],
      years_experience: 0,
      availability: emptyAvailability("Australia/Sydney"),
      preferences: {
        desiredTitles: [],
        industries: [],
        employmentTypes: [],
        arrangements: [],
        preferredLocations: [],
        willingToRelocate: false,
      },
      marketplace_discoverable: false,
      marketplace_paused: false,
      hidden_org_ids: [],
      notification_prefs: {
        inApp: true,
        email: false,
        clarificationRequests: true,
        invitations: false,
        jobRecommendations: true,
        maxClarificationsPerWeek: 3,
      },
      applicant_only: false,
      is_demo: false,
      profile_updated_at: now,
      availability_updated_at: now,
      salary_updated_at: now,
      created_at: now,
    });
    if (candErr) {
      throw new StorageError(`Failed to create candidate: ${candErr.message}`, "unavailable", { cause: candErr });
    }
    user.candidateId = candidateId;

    const { error: consentErr } = await service.from("consent_events").insert({
      id: newId("cns"),
      candidate_id: candidateId,
      type: "application_processing",
      granted: true,
      context: "Accepted terms at sign-up",
      at: now,
    });
    if (consentErr) {
      throw new StorageError(`Failed to record consent: ${consentErr.message}`, "unavailable", { cause: consentErr });
    }
  }

  // Establish user session cookies when password signup (admin create does not set session).
  if (input.password && !input.existingAuthUserId) {
    try {
      const sb = await userClient();
      const { error: signInErr } = await sb.auth.signInWithPassword({ email, password: input.password });
      if (signInErr) {
        // Account exists; session may still be established via startSession cookie for Matchbase.
        // Surface as soft warning only — caller starts Matchbase session separately.
      }
    } catch {
      // Cookie session for Matchbase is started by the caller.
    }
  }

  return { user, orgId };
}

/** Look up whether a profiles row already exists for this email (signup duplicate check). */
export async function supabaseEmailTaken(email: string): Promise<boolean> {
  const service = serviceClient();
  const { data, error } = await service.from("profiles").select("id").eq("email", email.toLowerCase()).maybeSingle();
  if (error) throw new StorageError(`Failed to check email: ${error.message}`, "unavailable", { cause: error });
  return !!data;
}

/** True when a different Auth user already owns this email. Never treats that row as the current user. */
export async function supabaseEmailTakenByOther(email: string, userId: string): Promise<boolean> {
  const service = serviceClient();
  const { data, error } = await service.from("profiles").select("id").eq("email", email.toLowerCase()).maybeSingle();
  if (error) throw new StorageError(`Failed to check email: ${error.message}`, "unavailable", { cause: error });
  return !!data && data.id !== userId;
}

async function keepExistingOAuthProfile(
  service: ReturnType<typeof serviceClient>,
  authUserId: string,
  input: BootstrapAccountInput,
): Promise<BootstrapAccountResult | null> {
  const email = input.email.trim().toLowerCase();
  const { data: existingProfile, error: existingErr } = await service
    .from("profiles")
    .select("id, email, name, created_at, is_demo")
    .eq("id", authUserId)
    .maybeSingle();
  if (existingErr) {
    throw new StorageError(`Failed to load profile: ${existingErr.message}`, "unavailable", { cause: existingErr });
  }
  if (!existingProfile) {
    const { error: insertErr } = await service.from("profiles").insert({
      id: authUserId,
      email,
      name: input.name,
      is_demo: false,
    });
    if (insertErr) {
      if (/duplicate|unique/i.test(insertErr.message)) {
        throw new StorageError("An account with this email already exists. Try signing in.", "conflict", { cause: insertErr });
      }
      throw new StorageError(`Failed to create profile: ${insertErr.message}`, "unavailable", { cause: insertErr });
    }
    return null;
  }

  const [{ data: candidateRow, error: candErr }, { data: memberRow, error: memErr }] = await Promise.all([
    service.from("candidates").select("id").eq("user_id", authUserId).maybeSingle(),
    service.from("org_members").select("org_id").eq("user_id", authUserId).limit(1).maybeSingle(),
  ]);
  if (candErr) throw new StorageError(`Failed to load candidate: ${candErr.message}`, "unavailable", { cause: candErr });
  if (memErr) throw new StorageError(`Failed to load membership: ${memErr.message}`, "unavailable", { cause: memErr });

  const user: User = {
    id: authUserId,
    email: String(existingProfile.email),
    name: String(existingProfile.name),
    createdAt: String(existingProfile.created_at),
    isDemo: Boolean(existingProfile.is_demo),
    candidateId: candidateRow?.id ? String(candidateRow.id) : undefined,
  };

  if (input.accountType === "candidate" && candidateRow?.id) return { user };
  if (input.accountType === "employer" && memberRow?.org_id) return { user, orgId: String(memberRow.org_id) };

  if (!candidateRow && !memberRow) {
    const { error: nameErr } = await service.from("profiles").update({ name: input.name }).eq("id", authUserId);
    if (nameErr) throw new StorageError(`Failed to update profile: ${nameErr.message}`, "unavailable", { cause: nameErr });
    user.name = input.name;
  }
  return null;
}
