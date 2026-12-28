import "server-only";
import { brand } from "@/config/brand";
import { env, integrations } from "@/config/env";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

/**
 * Blocking and reporting in team chat (App Store guideline 1.2).
 * Blocks belong to the person who blocks, kept on their sign-in (Supabase user_metadata),
 * so they follow them across every workplace.
 */

type WithBlocks = { blockedUserIds?: string[] };

export async function blockedBy(userId: string): Promise<string[]> {
  if (dataMode() !== "supabase") return [...((db().users.find((u) => u.id === userId) as WithBlocks | undefined)?.blockedUserIds ?? [])];
  const { data } = await serviceClient().auth.admin.getUserById(userId);
  const list = (data.user?.user_metadata as { blocked_user_ids?: unknown } | undefined)?.blocked_user_ids;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

export async function setBlocked(userId: string, otherUserId: string, block: boolean): Promise<string[]> {
  const current = new Set(await blockedBy(userId));
  if (block) current.add(otherUserId);
  else current.delete(otherUserId);
  const next = [...current].slice(0, 500);
  if (dataMode() !== "supabase") {
    const u = db().users.find((x) => x.id === userId) as WithBlocks | undefined;
    if (u) u.blockedUserIds = next;
    commit();
    return next;
  }
  const sb = serviceClient();
  const { data } = await sb.auth.admin.getUserById(userId);
  const { error } = await sb.auth.admin.updateUserById(userId, { user_metadata: { ...(data.user?.user_metadata ?? {}), blocked_user_ids: next } });
  if (error) throw new Error(`Could not save the block: ${error.message}`);
  return next;
}

/** Email a message report to Matchbase support, so it's looked at within 24 hours. Never throws. */
export async function emailReportToSupport(report: { orgName: string; reporter: string; sender: string; body: string; reason: string; at: string }) {
  if (!integrations.email || process.env.NODE_ENV === "test") return;
  const subject = `Reported message · ${report.orgName}`;
  const text = [
    `A message was reported in team chat.`,
    ``,
    `Business: ${report.orgName}`,
    `Reported by: ${report.reporter}`,
    `Sent by: ${report.sender}`,
    `Reason: ${report.reason || "Not given"}`,
    `Sent at: ${report.at}`,
    ``,
    `Message:`,
    report.body.slice(0, 2000),
  ].join("\n");
  const from = "admin@matchbase.com.au";
  try {
    if (env.EMAIL_PROVIDER === "resend") {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.EMAIL_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [brand.supportEmail], subject, text }),
        signal: AbortSignal.timeout(12_000),
      });
    } else if (env.EMAIL_PROVIDER === "postmark") {
      await fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": env.EMAIL_API_KEY ?? "" },
        body: JSON.stringify({ From: from, To: brand.supportEmail, Subject: subject, TextBody: text, MessageStream: "outbound" }),
        signal: AbortSignal.timeout(12_000),
      });
    }
  } catch {
    /* The report is still recorded and the business's managers are notified. */
  }
}
