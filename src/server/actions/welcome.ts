"use server";

import { clearWelcomePending } from "@/server/auth/welcome";

/** Closes the first-account welcome popup. The person stays on the page they already landed on. */
export async function dismissWelcome() {
  await clearWelcomePending();
}
