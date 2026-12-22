import "server-only";

import type { Candidate } from "@/lib/domain/types";
import { availabilityCompletion, COMPLETION_LABEL, profileCompletion } from "@/lib/beta/completion";
import { StorageError } from "@/server/db/errors";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { notify } from "@/server/services/audit";
import { serviceClient } from "@/server/supabase/clients";

const SETTINGS_ID = "default";

async function readSupabaseBetaMode(): Promise<boolean> {
  const { data, error } = await serviceClient().from("platform_settings").select("beta_mode").eq("id", SETTINGS_ID).maybeSingle();
  if (error) throw new StorageError(`Couldn't read beta mode: ${error.message}`, "unavailable", { cause: error });
  return data?.beta_mode === true;
}

/** Practice data keeps its own switch. The live site reads the real database, and the default is off. */
export async function isBetaMode(): Promise<boolean> {
  if (dataMode() === "supabase") return readSupabaseBetaMode();
  return db().platform?.betaMode === true;
}

export async function saveBetaMode(on: boolean): Promise<void> {
  if (dataMode() !== "supabase") {
    setBetaMode(on);
    return;
  }
  const { error } = await serviceClient()
    .from("platform_settings")
    .upsert({ id: SETTINGS_ID, beta_mode: on, updated_at: new Date().toISOString() }, { onConflict: "id" });
  if (error) throw new StorageError(`Couldn't save beta mode: ${error.message}`, "unavailable", { cause: error });
}

export function setBetaMode(on: boolean) {
  const state = db();
  state.platform = { ...state.platform, betaMode: on };
}

const PROFILE_KEY = "beta-profile";
const AVAILABILITY_KEY = "beta-availability";

/** Keeps the two post-application reminders in step with saved profile and availability. Does not delete them when beta is off. */
export async function syncBetaReminders(userId: string, candidate: Candidate) {
  if (!(await isBetaMode())) return;
  const applied = db().applications.some((application) => application.candidateId === candidate.id);
  if (!applied) return;
  const changed = [
    upsertReminder(userId, PROFILE_KEY, profileCompletion(candidate), {
      title: "Complete your profile",
      body: (status) => `Your profile is ${COMPLETION_LABEL[status]}. Add your details, skills, experience and qualifications when you're ready.`,
      href: "/candidate/profile",
    }),
    upsertReminder(userId, AVAILABILITY_KEY, availabilityCompletion(candidate.availability), {
      title: "Set your availability",
      body: (status) => `Let employers know when you're available to work. Availability is ${COMPLETION_LABEL[status]}.`,
      href: "/candidate/availability",
    }),
  ].some(Boolean);
  if (changed) commit();
}

function upsertReminder(
  userId: string,
  sourceKey: string,
  status: ReturnType<typeof profileCompletion>,
  copy: { title: string; body: (status: ReturnType<typeof profileCompletion>) => string; href: string },
): boolean {
  const existing = db().notifications.find((item) => item.userId === userId && item.sourceKey === sourceKey);
  const body = copy.body(status);
  if (status === "completed") {
    if (!existing) return false;
    let changed = false;
    if (!existing.readAt) {
      existing.readAt = new Date().toISOString();
      changed = true;
    }
    if (existing.title !== copy.title || existing.body !== body) {
      existing.title = copy.title;
      existing.body = body;
      changed = true;
    }
    return changed;
  }
  if (existing) {
    if (existing.title === copy.title && existing.body === body && existing.href === copy.href) return false;
    existing.title = copy.title;
    existing.body = body;
    existing.href = copy.href;
    return true;
  }
  notify({
    userId,
    kind: "system",
    title: copy.title,
    body,
    href: copy.href,
    section: "job_search",
    sourceKey,
    actionRequired: true,
  });
  return true;
}

export function betaNotificationVisible(sourceKey: string | undefined, beta: boolean): boolean {
  if (beta) return true;
  return !sourceKey?.startsWith("beta-");
}

/** Candidate Verify stays in the product, but private beta does not let anyone open it. */
export function verifyHrefBlocked(href: string | undefined, beta: boolean): boolean {
  if (!beta || !href) return false;
  return href === "/candidate/verify" || href.startsWith("/candidate/verify/");
}

/** Preferences stay in the product, but private beta does not let anyone open them. */
export function preferencesHrefBlocked(href: string | undefined, beta: boolean): boolean {
  if (!beta || !href) return false;
  return href === "/candidate/preferences" || href.startsWith("/candidate/preferences/");
}
