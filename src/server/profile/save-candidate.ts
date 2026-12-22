import "server-only";
import type { Candidate, ConsentType } from "@/lib/domain/types";
import { StorageError } from "@/server/db/errors";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";

/**
 * Writes the identity-check record. Candidates cannot update this column
 * themselves: a verified badge is stored only after the server accepts a provider result.
 */
export async function persistIdentityVerification(candidate: Candidate): Promise<void> {
  if (dataMode() !== "supabase") {
    commit();
    return;
  }
  const { error } = await serviceClient()
    .from("candidates")
    .update({
      identity_verification: candidate.identityVerification ?? null,
      profile_updated_at: candidate.profileUpdatedAt,
    })
    .eq("id", candidate.id);
  if (error) throw new StorageError(`Identity save failed: ${error.message}`, "unavailable", { cause: error });
}

/** Writes the candidate the action just edited. Practice accounts stay in the local records. */
export async function persistCandidate(candidate: Candidate): Promise<void> {
  if (dataMode() !== "supabase") {
    commit();
    return;
  }

  const sb = await userClient();
  const patch = candidateSelfPatch(candidate);
  const extras = { cover: patch.cover, skill_offers: patch.skill_offers };
  delete patch.cover;
  delete patch.skill_offers;
  const { error } = await sb.from("candidates").update(patch).eq("id", candidate.id);
  if (error) throw new StorageError(`Profile save failed: ${error.message}`, "unavailable", { cause: error });
  const { error: extraError } = await sb.from("candidates").update(extras).eq("id", candidate.id);
  if (extraError && !/column|schema cache/i.test(extraError.message)) {
    throw new StorageError(`Profile save failed: ${extraError.message}`, "unavailable", { cause: extraError });
  }
  await syncResume(candidate);
  await syncPhoto(candidate);
}

/** Keeps the account menu and any linked employee record on the saved name. */
export async function syncSavedName(userId: string, fullName: string): Promise<void> {
  if (dataMode() !== "supabase") {
    const state = db();
    const account = state.users.find((user) => user.id === userId);
    if (account) account.name = fullName;
    for (const employee of state.employees ?? []) {
      if (employee.userId === userId) employee.fullName = fullName;
    }
    return;
  }

  const sb = await userClient();
  const { error } = await sb.from("profiles").update({ name: fullName }).eq("id", userId);
  if (error) throw new StorageError(`Name save failed: ${error.message}`, "unavailable", { cause: error });
  const service = serviceClient();
  await service.from("employees").update({ full_name: fullName }).eq("user_id", userId);
}

export async function recordCandidateConsent(candidateId: string, type: ConsentType, granted: boolean, context: string): Promise<void> {
  if (dataMode() !== "supabase") return;
  const sb = await userClient();
  const { error } = await sb.from("consent_events").insert({
    candidate_id: candidateId,
    type,
    granted,
    context,
  });
  if (error) throw new StorageError(`Consent save failed: ${error.message}`, "unavailable", { cause: error });
}

export async function candidateHasPendingDeletion(userId: string): Promise<boolean> {
  if (dataMode() !== "supabase") return false;
  const sb = await userClient();
  const { data, error } = await sb.from("deletion_requests").select("id").eq("user_id", userId).eq("status", "pending").limit(1);
  if (error) throw new StorageError(`Deletion check failed: ${error.message}`, "unavailable", { cause: error });
  return (data?.length ?? 0) > 0;
}

export async function requestLiveAccountDeletion(userId: string, candidateId: string): Promise<void> {
  const sb = await userClient();
  const { error } = await sb.from("deletion_requests").insert({ user_id: userId, candidate_id: candidateId });
  if (error) throw new StorageError(`Deletion request failed: ${error.message}`, "unavailable", { cause: error });
}

function candidateSelfPatch(candidate: Candidate): Record<string, unknown> {
  return {
    full_name: candidate.fullName,
    preferred_name: candidate.preferredName,
    phone: candidate.phone ?? null,
    location: candidate.location,
    headline: candidate.headline,
    summary: candidate.summary,
    search_status: candidate.searchStatus,
    experience: candidate.experience,
    skills: candidate.skills,
    education: candidate.education ?? [],
    interests: candidate.interests ?? [],
    qualifications: candidate.qualifications ?? [],
    years_experience: Number.isFinite(candidate.yearsExperience) ? candidate.yearsExperience : 0,
    availability: candidate.availability,
    preferences: candidate.preferences,
    work_rights: candidate.workRights ?? null,
    work_rights_text: candidate.workRightsText ?? null,
    marketplace_discoverable: candidate.marketplace?.discoverable ?? false,
    marketplace_paused: candidate.marketplace?.paused ?? false,
    hidden_org_ids: candidate.marketplace?.hiddenOrgIds ?? [],
    notification_prefs: candidate.notificationPrefs,
    cover: candidate.cover ?? null,
    skill_offers: candidate.skillOffers ?? [],
    profile_updated_at: candidate.profileUpdatedAt,
    availability_updated_at: candidate.availabilityUpdatedAt,
    salary_updated_at: candidate.salaryUpdatedAt,
  };
}

async function syncResume(candidate: Candidate): Promise<void> {
  const sb = await userClient();
  if (!candidate.resume) {
    await sb.from("candidate_resumes").delete().eq("candidate_id", candidate.id);
    return;
  }
  const resume = candidate.resume;
  const { error } = await sb.from("candidate_resumes").upsert(
    {
      candidate_id: candidate.id,
      id: resume.id || newId("doc"),
      file_name: resume.fileName,
      mime_type: resume.mimeType,
      size_bytes: resume.sizeBytes,
      storage_key: resume.storageKey,
      uploaded_at: resume.uploadedAt,
    },
    { onConflict: "candidate_id" },
  );
  if (error) throw new StorageError(`Resume save failed: ${error.message}`, "unavailable", { cause: error });
}

async function syncPhoto(candidate: Candidate): Promise<void> {
  const sb = await userClient();
  if (!candidate.photo) {
    await sb.from("candidate_photos").delete().eq("candidate_id", candidate.id);
    return;
  }
  const photo = candidate.photo;
  const { error } = await sb.from("candidate_photos").upsert(
    {
      candidate_id: candidate.id,
      mime_type: photo.mimeType,
      size_bytes: photo.sizeBytes,
      storage_key: photo.storageKey,
      uploaded_at: photo.uploadedAt,
    },
    { onConflict: "candidate_id" },
  );
  if (error) throw new StorageError(`Photo save failed: ${error.message}`, "unavailable", { cause: error });
}
