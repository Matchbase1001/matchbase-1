import "server-only";
import { dataMode } from "@/server/db/mode";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { removeStoredFile } from "@/server/services/storage";
import { serviceClient } from "@/server/supabase/clients";
import { audit } from "@/server/services/audit";
import { newId } from "@/server/util/ids";
import { UserFacingError } from "@/server/actions/result";

/**
 * Delete a person's Matchbase account (App Store guideline 5.1.1(v)).
 *
 * Removed straight away: the sign-in, the profile, résumé, photo, saved documents,
 * the marketplace listing, phone tokens, notifications and team access.
 *
 * Kept, because an employer must keep them by law (Fair Work: employee records for
 * 7 years): an employer's own employee record, hours, timesheets and pay. These are
 * unlinked from the account and can't be reached by signing in again. Applications an
 * employer already received stay with that employer, as the privacy policy says.
 *
 * Blocked: the only owner of a business that has other people in it. They hand the
 * business over first, so nobody else loses access.
 */

const DELETED_NAME = "Deleted user";
const placeholderEmail = (id: string) => `deleted-${id.replace(/[^a-zA-Z0-9-]/g, "")}@deleted.matchbase.invalid`;
const nowIso = () => new Date().toISOString();

export class OwnerMustHandOver extends UserFacingError {}

function ownerMessage(names: string[]) {
  const list = names.join(", ");
  return `You're the only owner of ${list}. Make someone else an owner in Access & permissions first, or email support@matchbase.com.au to close the business. Then you can delete your account.`;
}

export async function deleteAccount(userId: string): Promise<void> {
  if (dataMode() === "supabase") return deleteLive(userId);
  return deleteDemo(userId);
}

async function deleteLive(userId: string) {
  const sb = serviceClient();
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new StorageError(`Could not delete the account (${what}): ${error.message}`, "unavailable", { cause: error });
  };

  // 1. Businesses this person is the only owner of, with other people in them.
  const { data: owned, error: ownedErr } = await sb.from("org_members").select("org_id").eq("user_id", userId).eq("role", "owner");
  fail("memberships", ownedErr);
  const blocking: string[] = [];
  for (const { org_id } of owned ?? []) {
    const [{ count: otherOwners }, { count: others }, { count: staff }] = await Promise.all([
      sb.from("org_members").select("id", { count: "exact", head: true }).eq("org_id", org_id).eq("role", "owner").neq("user_id", userId),
      sb.from("org_members").select("id", { count: "exact", head: true }).eq("org_id", org_id).neq("user_id", userId),
      sb.from("employees").select("id", { count: "exact", head: true }).eq("org_id", org_id).neq("status", "ended"),
    ]);
    if (!otherOwners && ((others ?? 0) > 0 || (staff ?? 0) > 0)) {
      const { data: org } = await sb.from("organisations").select("name").eq("id", org_id).maybeSingle();
      blocking.push(org?.name ?? "a business");
    }
  }
  if (blocking.length) throw new OwnerMustHandOver(ownerMessage(blocking));

  // 2. Profile, résumé, photo and saved documents.
  const { data: candidates, error: candErr } = await sb.from("candidates").select("id").eq("user_id", userId);
  fail("profile", candErr);
  for (const { id } of candidates ?? []) {
    const [{ data: photo }, { data: resume }] = await Promise.all([
      sb.from("candidate_photos").select("storage_key").eq("candidate_id", id).maybeSingle(),
      sb.from("candidate_resumes").select("storage_key").eq("candidate_id", id).maybeSingle(),
    ]);
    for (const key of [photo?.storage_key, resume?.storage_key]) if (key) await removeStoredFile(key).catch(() => undefined);
    await sb.from("candidate_photos").delete().eq("candidate_id", id);
    await sb.from("candidate_resumes").delete().eq("candidate_id", id);
    await sb.from("premium_cover_letters").delete().eq("candidate_id", id);
    await sb.from("premium_resume_documents").delete().eq("candidate_id", id);
    const { error } = await sb
      .from("candidates")
      .update({
        user_id: null,
        full_name: DELETED_NAME,
        preferred_name: "",
        email: placeholderEmail(id),
        phone: null,
        location: { lat: 0, lng: 0, label: "", city: "", country: "" },
        headline: "",
        summary: "",
        experience: [],
        skills: [],
        education: [],
        interests: [],
        qualifications: [],
        languages: [],
        work_rights: null,
        work_rights_text: null,
        marketplace_discoverable: false,
        marketplace_paused: true,
        cover: null,
      })
      .eq("id", id);
    fail("profile details", error);
    await sb.from("deletion_requests").update({ status: "completed" }).eq("user_id", userId).eq("status", "pending");
  }

  // 3. Work: the employer keeps their record, unlinked from this login.
  fail("staff records", (await sb.from("employees").update({ user_id: null }).eq("user_id", userId)).error);

  // 4. Access, phones and inbox.
  fail("team access", (await sb.from("org_members").delete().eq("user_id", userId)).error);
  for (const table of ["push_tokens", "notifications", "notification_outbox", "saved_filters", "user_entitlements"]) {
    await sb.from(table).delete().eq("user_id", userId);
  }

  // 5. The account itself. The profile row stays as "Deleted user" so old messages and
  //    approvals still read correctly; the sign-in is removed, so the email and the
  //    Apple or Google login can be used again for a brand new account.
  fail("account name", (await sb.from("profiles").update({ name: DELETED_NAME, email: placeholderEmail(userId) }).eq("id", userId)).error);
  const soft = await sb.auth.admin.deleteUser(userId, true);
  if (soft.error) {
    // Fall back to locking the login for good.
    const lock = await sb.auth.admin.updateUserById(userId, { email: placeholderEmail(userId), user_metadata: {}, ban_duration: "876000h" });
    fail("sign-in", lock.error);
  }
  audit({ actorId: userId, action: "account.deleted", targetType: "user", targetId: userId });
}

function deleteDemo(userId: string) {
  const state = db();
  const ownedOrgIds = state.members.filter((m) => m.userId === userId && m.role === "owner").map((m) => m.orgId);
  const blocking = ownedOrgIds
    .filter((orgId) => {
      const otherOwners = state.members.some((m) => m.orgId === orgId && m.role === "owner" && m.userId !== userId);
      const others = state.members.some((m) => m.orgId === orgId && m.userId !== userId) || (state.employees ?? []).some((e) => e.orgId === orgId && e.status !== "ended" && e.userId !== userId);
      return !otherOwners && others;
    })
    .map((orgId) => state.organisations.find((o) => o.id === orgId)?.name ?? "a business");
  if (blocking.length) throw new OwnerMustHandOver(ownerMessage(blocking));

  for (const c of state.candidates.filter((x) => x.userId === userId)) {
    Object.assign(c, {
      userId: undefined,
      fullName: DELETED_NAME,
      preferredName: "",
      email: placeholderEmail(c.id),
      phone: undefined,
      location: { lat: 0, lng: 0, label: "", city: "", country: "" },
      headline: "",
      summary: "",
      experience: [],
      skills: [],
      education: [],
      interests: [],
      qualifications: [],
      languages: [],
      workRights: undefined,
      workRightsText: undefined,
      resume: undefined,
      photo: undefined,
      cover: undefined,
      marketplace: { discoverable: false, paused: true, hiddenOrgIds: [] },
    });
    for (const r of state.deletionRequests.filter((x) => x.userId === userId && x.status === "pending")) r.status = "completed";
    if (!state.deletionRequests.some((r) => r.userId === userId)) state.deletionRequests.push({ id: newId("del"), userId, candidateId: c.id, requestedAt: nowIso(), status: "completed" });
  }
  for (const e of (state.employees ?? []).filter((x) => x.userId === userId)) e.userId = undefined;
  state.members = state.members.filter((m) => m.userId !== userId);
  state.pushTokens = (state.pushTokens ?? []).filter((t) => t.userId !== userId);
  state.notifications = state.notifications.filter((n) => n.userId !== userId);
  state.savedFilters = state.savedFilters.filter((f) => (f as { userId?: string }).userId !== userId);
  state.credentials = state.credentials.filter((c) => (c as { userId?: string }).userId !== userId);
  state.authIdentities = (state.authIdentities ?? []).filter((a) => (a as { userId?: string }).userId !== userId);
  const user = state.users.find((u) => u.id === userId);
  if (user) Object.assign(user, { name: DELETED_NAME, email: placeholderEmail(userId) });
  audit({ actorId: userId, action: "account.deleted", targetType: "user", targetId: userId });
  commit();
}
