import "server-only";
import { cookies } from "next/headers";
import type { Organisation, Workplace } from "@/lib/domain/types";
import {
  MANAGE_WORKSPACE_COOKIE,
  payrollScopeOf,
  resolveManageWorkspace,
  type PayrollScope,
} from "@/lib/workforce/manage-workspace";

export async function readManageWorkspaceCookie(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(MANAGE_WORKSPACE_COOKIE)?.value;
}

export async function loadManageWorkspace(org: Pick<Organisation, "workplaces" | "settings">): Promise<{
  workplace: Workplace | null;
  workplaces: Workplace[];
  needsCreate: boolean;
  payrollScope: PayrollScope;
}> {
  const requested = await readManageWorkspaceCookie();
  const resolved = resolveManageWorkspace(org.workplaces, requested);
  return { ...resolved, payrollScope: payrollScopeOf(org.settings) };
}
