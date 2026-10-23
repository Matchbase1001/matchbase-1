import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { aud } from "@/lib/payroll/display";
import { XeroGhostButton, XeroPageHeader, XeroPanel } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Single Touch Payroll · Payroll" };

export default async function PayrollStpPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = wf(db());
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id && r.status === "finalised");
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const taxReady = employees.filter((e) => {
    const p = (state.payrollProfiles ?? []).find((x) => x.employeeId === e.id);
    return p && p.taxDeclarationStatus !== "missing";
  }).length;

  return (
    <>
      <XeroPageHeader title="Single Touch Payroll" actions={<XeroGhostButton href="/employer/payroll/settings">Payroll settings</XeroGhostButton>} />
      <div className="mb-4 rounded-lg border border-[#ff5630]/35 bg-white p-4 dark:border-danger-fg/40 dark:bg-surface">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="danger">Not configured</Badge>
          <span className="font-semibold text-[#172b4d] dark:text-foreground">STP reporting is off</span>
        </div>
        <p className="mt-2 text-[14px] text-[#6b7785]">Live STP needs ATO credentials and reviewed tax declarations. Nothing is lodged in this demo.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <XeroPanel className="p-4">
          <p className="text-[13px] text-[#6b7785]">Finalised runs (would lodge)</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums">{runs.length}</p>
        </XeroPanel>
        <XeroPanel className="p-4">
          <p className="text-[13px] text-[#6b7785]">Tax + super in those runs</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums">{aud(runs.reduce((s, r) => s + r.totals.taxCents + r.totals.superCents, 0))}</p>
        </XeroPanel>
        <XeroPanel className="p-4">
          <p className="text-[13px] text-[#6b7785]">Tax declarations on file</p>
          <p className="mt-1 text-[24px] font-semibold tabular-nums">
            {taxReady}/{employees.length}
          </p>
          <Link href="/employer/payroll/employees" className="mt-1 text-[13px] text-[#0052cc] hover:underline dark:text-primary">
            View employees
          </Link>
        </XeroPanel>
      </div>
    </>
  );
}
