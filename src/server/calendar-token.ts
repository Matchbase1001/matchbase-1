import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { brand } from "@/config/brand";
import { env } from "@/config/env";

/** Private calendar links: the user id plus a signature, so the feed needs no sign-in. */
const key = () => `${env.SESSION_SECRET}:calendar-feed:v1`;
const sig = (userId: string) => createHmac("sha256", key()).update(userId).digest("base64url").slice(0, 32);

export function calendarFeedUrl(userId: string): string {
  const token = `${Buffer.from(userId).toString("base64url")}.${sig(userId)}`;
  return `${brand.siteUrl.replace(/\/$/, "")}/calendar/${token}.ics`;
}

/** The user behind a calendar link, or null when the link was changed. */
export function userFromCalendarToken(token: string): string | null {
  const [idPart, given] = token.replace(/\.ics$/, "").split(".");
  if (!idPart || !given) return null;
  const userId = Buffer.from(idPart, "base64url").toString("utf8");
  if (!userId) return null;
  const want = Buffer.from(sig(userId));
  const got = Buffer.from(given);
  return want.length === got.length && timingSafeEqual(want, got) ? userId : null;
}
