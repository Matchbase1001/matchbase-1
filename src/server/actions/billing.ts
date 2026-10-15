"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSensitive } from "@/server/auth/passcode";
import { BillingError, openPortal, setMockCancellation, startPlanChange } from "@/server/services/billing";
import { run, UserFacingError, type ActionResult } from "./result";

async function wrap<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BillingError) throw new UserFacingError(err.message);
    throw err;
  }
}

export async function changePlan(planId: string): Promise<ActionResult<{ url: string | null; simulated: boolean }>> {
  return run(async () => {
    const ctx = await requireSensitive("billing:manage");
    const plan = z.enum(["free", "growth", "business", "enterprise"]).parse(planId);
    const res = await wrap(() => startPlanChange({ orgId: ctx.org.id, userId: ctx.user.id, email: ctx.user.email, planId: plan }));
    revalidatePath("/employer", "layout");
    return res;
  });
}

export async function openBillingPortal(): Promise<ActionResult<{ url: string }>> {
  return run(async () => {
    const ctx = await requireSensitive("billing:manage");
    return { url: await wrap(() => openPortal(ctx.org.id)) };
  });
}

export async function setCancelAtPeriodEnd(cancel: boolean): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireSensitive("billing:manage");
    await wrap(async () => setMockCancellation(ctx.org.id, ctx.user.id, cancel));
    revalidatePath("/employer/billing");
    return undefined;
  });
}
