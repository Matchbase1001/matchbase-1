"use server";

import { deleteAccount } from "@/server/account-deletion";
import { endSession, getSessionUser } from "@/server/auth/session";
import { run, UserFacingError, type ActionResult } from "./result";

/** Delete the signed-in account, then sign out. The person types DELETE to confirm. */
export async function deleteMyAccount(input: { confirm: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    if (input.confirm.trim().toUpperCase() !== "DELETE") throw new UserFacingError("Type DELETE to confirm.");
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in again, then try once more.");
    await deleteAccount(session.user.id);
    await endSession();
  });
}
