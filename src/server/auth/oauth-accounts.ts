import type { User } from "@/lib/domain/types";
import type { AuthIdentity, DemoState } from "@/server/demo/state";
import { newId } from "@/server/util/ids";
import { PROVIDER_LABELS, type OAuthProvider, type VerifiedProfile } from "./oidc";

/** A Google/Apple account that isn't linked to anyone yet, waiting for the person to finish signing up. */
export interface PendingOAuthSignup {
  provider: OAuthProvider;
  subject: string;
  /** Only set when the provider has verified it. Otherwise the person enters an email and confirms it with a code. */
  email?: string;
  /** An email the provider shared but hasn't verified: a starting suggestion only. */
  suggestedEmail?: string;
  name?: string;
}

export type SignInResolution = { kind: "user"; user: User; linked: boolean } | { kind: "signup"; pending: PendingOAuthSignup };

export function identitiesFor(state: DemoState, userId: string): AuthIdentity[] {
  return (state.authIdentities ?? []).filter((i) => i.userId === userId);
}

/** How a member with no password confirms it's them: a recent Google/Apple sign-in, or signing in again. Null when they have a password. */
export interface PasswordlessConfirm {
  recent: boolean;
  providers: { provider: OAuthProvider; label: string }[];
}

export function passwordlessConfirmation(state: DemoState, userId: string, signedInRecently: boolean): PasswordlessConfirm | null {
  if (state.credentials.some((c) => c.userId === userId)) return null;
  const providers = [...new Set(identitiesFor(state, userId).map((i) => i.provider))];
  return { recent: signedInRecently, providers: providers.map((provider) => ({ provider, label: PROVIDER_LABELS[provider] })) };
}

export function linkIdentity(state: DemoState, user: User, identity: { provider: OAuthProvider; subject: string; email?: string }, now: Date): AuthIdentity {
  const list = (state.authIdentities ??= []);
  const record: AuthIdentity = {
    id: newId("idn"),
    userId: user.id,
    provider: identity.provider,
    subject: identity.subject,
    email: identity.email,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
  };
  list.push(record);
  return record;
}

/**
 * Decides who a verified Google/Apple profile signs in as:
 * 1. the user already linked to this provider account;
 * 2. otherwise the user with the same email, if the provider has verified that email (the account is linked);
 * 3. otherwise nobody yet: the person finishes signing up with what the provider shared filled in.
 * An unverified (or missing) email never links to an account: the person has to
 * confirm an email with a code first.
 */
export function resolveOAuthUser(state: DemoState, profile: VerifiedProfile, now: Date): SignInResolution {
  const list = (state.authIdentities ??= []);
  const existing = list.find((i) => i.provider === profile.provider && i.subject === profile.subject);
  if (existing) {
    const user = state.users.find((u) => u.id === existing.userId);
    if (user) {
      existing.lastUsedAt = now.toISOString();
      if (profile.email && profile.emailVerified) existing.email = profile.email;
      return { kind: "user", user, linked: false };
    }
    list.splice(list.indexOf(existing), 1);
  }

  const base = { provider: profile.provider, subject: profile.subject, name: profile.name };
  if (!profile.email || !profile.emailVerified) return { kind: "signup", pending: { ...base, suggestedEmail: profile.email } };

  const byEmail = state.users.find((u) => u.email.toLowerCase() === profile.email);
  if (byEmail) {
    linkIdentity(state, byEmail, profile, now);
    return { kind: "user", user: byEmail, linked: true };
  }
  return { kind: "signup", pending: { ...base, email: profile.email } };
}

/**
 * How this person signs in, in either data mode. Live accounts read the
 * identities Supabase Auth holds for the signed-in user.
 */
export async function signInMethods(userId: string): Promise<{ hasPassword: boolean; identities: AuthIdentity[] }> {
  const { dataMode } = await import("@/server/db/mode");
  if (dataMode() === "demo") {
    const { db } = await import("@/server/demo/store");
    const state = db();
    return { hasPassword: state.credentials.some((c) => c.userId === userId), identities: identitiesFor(state, userId) };
  }
  const { userClient } = await import("@/server/supabase/clients");
  const { data } = await (await userClient()).auth.getUser();
  const list = data.user?.id === userId ? (data.user.identities ?? []) : [];
  return {
    hasPassword: list.some((i) => i.provider === "email"),
    identities: list
      .filter((i) => i.provider === "google" || i.provider === "apple")
      .map((i) => ({
        id: i.identity_id ?? i.id,
        userId,
        provider: i.provider as OAuthProvider,
        subject: i.id,
        email: typeof i.identity_data?.email === "string" ? i.identity_data.email : undefined,
        createdAt: i.created_at ?? new Date(0).toISOString(),
        lastUsedAt: i.last_sign_in_at ?? i.updated_at ?? i.created_at ?? new Date(0).toISOString(),
      })),
  };
}

/** Async form of passwordlessConfirmation that works on the live site too. */
export async function passwordlessConfirmationFor(userId: string, signedInRecently: boolean): Promise<PasswordlessConfirm | null> {
  const { hasPassword, identities } = await signInMethods(userId);
  if (hasPassword) return null;
  const providers = [...new Set(identities.map((i) => i.provider))];
  return { recent: signedInRecently, providers: providers.map((provider) => ({ provider, label: PROVIDER_LABELS[provider] })) };
}
