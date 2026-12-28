import "server-only";
import { cookies } from "next/headers";
import { env } from "@/config/env";
import { WELCOME_COOKIE } from "@/server/auth/cookie-name";

const WELCOME_MAX_AGE_SECONDS = 60 * 60;

/** Marks this browser as a brand-new account so the welcome popup can show after the usual redirect. */
export async function markWelcomePending() {
  const jar = await cookies();
  jar.set(WELCOME_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: WELCOME_MAX_AGE_SECONDS,
  });
}

export async function welcomePending(): Promise<boolean> {
  return (await cookies()).get(WELCOME_COOKIE)?.value === "1";
}

export async function clearWelcomePending() {
  (await cookies()).delete(WELCOME_COOKIE);
}
