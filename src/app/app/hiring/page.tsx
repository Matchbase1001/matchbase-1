import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { orgProductEntitlements, productsAvailableToMember, resolvePreferredProduct } from "@/lib/products/access";
import { PRODUCT_PREF_KEY } from "@/lib/products/types";
import { HIRING_IMPLEMENTATION_HOME, PRODUCT_HOME } from "@/lib/products/routing";
import { requireEmployer } from "@/server/auth/session";
import { perfLog, perfStart } from "@/server/perf-log";

/** Hiring entry reads the session cookie and is never a static page. */
export const dynamic = "force-dynamic";

/**
 * Authenticated Matchbase Hiring entry. Public marketing lives at /hiring.
 * Validates org entitlement + member permissions; never loops.
 */
export default async function AppHiringEntryPage() {
  const started = perfStart();
  try {
  const ctx = await requireEmployer();
  const entitlements = orgProductEntitlements(ctx.org);
  const available = productsAvailableToMember({ entitlements, permissions: ctx.access.permissions });
  const jar = await cookies();
  const preferred = resolvePreferredProduct(available, jar.get(PRODUCT_PREF_KEY)?.value);

  if (!available.includes("hiring")) {
    if (preferred === "teams" || available.includes("teams")) redirect(PRODUCT_HOME.teams);
    redirect("/employer/settings");
  }

  redirect(HIRING_IMPLEMENTATION_HOME);
  } finally {
    perfLog("page.app.hiring", started);
  }
}
