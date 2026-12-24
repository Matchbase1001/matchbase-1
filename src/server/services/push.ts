import "server-only";
/**
 * Phone push notifications through Expo's push service (it delivers to Apple
 * and Google). The app registers its token after sign-in; every in-app
 * notification (new shift, pick-up shift, swap, chat message, announcement,
 * certificate reminder …) is also sent as a push to that person's phones.
 * Tokens Expo reports as no longer registered are removed.
 */
import { dataMode } from "@/server/db";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const TOKEN_RE = /^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{10,}\]$/;

export const isPushToken = (t: string) => TOKEN_RE.test(t);

export async function savePushToken(userId: string, token: string, platform: string): Promise<void> {
  if (!isPushToken(token)) throw new Error("Not an Expo push token");
  const updatedAt = new Date().toISOString();
  if (dataMode() === "demo") {
    const s = db();
    s.pushTokens = [...(s.pushTokens ?? []).filter((t) => t.token !== token), { token, userId, platform, updatedAt }];
    commit();
    return;
  }
  const { error } = await serviceClient().from("push_tokens").upsert({ token, user_id: userId, platform, updated_at: updatedAt }, { onConflict: "token" });
  if (error) throw new Error(`Couldn't save push token: ${error.message}`);
}

export async function removePushToken(userId: string, token: string): Promise<void> {
  if (dataMode() === "demo") {
    const s = db();
    s.pushTokens = (s.pushTokens ?? []).filter((t) => !(t.token === token && t.userId === userId));
    commit();
    return;
  }
  await serviceClient().from("push_tokens").delete().eq("token", token).eq("user_id", userId);
}

async function tokensFor(userId: string): Promise<string[]> {
  if (dataMode() === "demo") return (db().pushTokens ?? []).filter((t) => t.userId === userId).map((t) => t.token);
  const { data, error } = await serviceClient().from("push_tokens").select("token").eq("user_id", userId);
  if (error) return [];
  return (data ?? []).map((r) => String(r.token));
}

async function forget(tokens: string[]) {
  if (!tokens.length) return;
  if (dataMode() === "demo") {
    const s = db();
    s.pushTokens = (s.pushTokens ?? []).filter((t) => !tokens.includes(t.token));
    commit();
    return;
  }
  await serviceClient().from("push_tokens").delete().in("token", tokens);
}

/** Send one push to every phone this person signed in on. Never throws. */
export async function pushToUser(userId: string, msg: { title: string; body: string; href?: string }): Promise<number> {
  try {
    const tokens = await tokensFor(userId);
    if (!tokens.length || dataMode() === "demo") return 0;
    const res = await fetch(EXPO_PUSH, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(tokens.map((to) => ({ to, title: msg.title.slice(0, 120), body: msg.body.slice(0, 240), sound: "default", data: { href: msg.href ?? "/" } }))),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as { data?: { status: string; details?: { error?: string } }[] };
    const dead = (json.data ?? []).flatMap((r, i) => (r.status === "error" && r.details?.error === "DeviceNotRegistered" ? [tokens[i]!] : []));
    await forget(dead);
    return (json.data ?? []).filter((r) => r.status === "ok").length;
  } catch {
    return 0;
  }
}
