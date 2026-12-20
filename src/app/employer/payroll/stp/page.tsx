import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { aud } from "@/lib/payroll/display";
import { XeroGhostButton, XeroPageHeader, XeroPanel } from "@/components/payroll/payroll-chrome";
import { StpSandboxActions } from "@/components/payroll/stp-sandbox-actions";

export const metadata: Metadata = { title: "Single Touch Payroll · Payroll" };

export default async function PayrollStpPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id && r.status === "finalised");
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const taxReady = employees.filter((e) => {
    const p = (state.payrollProfiles ?? []).find((x) => x.employeeId === e.id);
    return p && p.taxDeclarationStatus !== "missing";
  }).length;
  const submissions = (state.stpSubmissions ?? [])
    .filter((s) => s.orgId === ctx.org.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const latestByRun = new Map<string, (typeof submissions)[number]>();
  for (const s of submissions) {
    if (!latestByRun.has(s.payRunId)) latestByRun.set(s.payRunId, s);
  }

  return (
    <>
      <XeroPageHeader title="Single Touch Payroll" actions={<XeroGhostButton href="/employer/payroll/settings">Payroll settings</XeroGhostButton>} />
      <div className="mb-4 rounded-lg border border-[#ff5630]/35 bg-white p-4 dark:border-danger-fg/40 dark:bg-surface">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="danger">Live lodging blocked</Badge>
          <span className="font-semibold text-[#172b4d] dark:text-foreground">Production ATO channel is off</span>
        </div>
        <p className="mt-2 text-[14px] text-[#6b7785]">
          Sandbox submit can return a simulated rejection that requires correction. Sandbox “accepted” is never inventing ATO acceptance for the live channel.
        </p>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <XeroPanel className="p-4">
          <p className="text-[13px] text-[#6b7785]">Finalised runs (sandbox eligible)</p>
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

      <XeroPanel className="mb-4 p-4">
        <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Sandbox STP submissions</h2>
        <p className="mt-1 text-[13px] text-[#6b7785]">Statuses below are demo-only. Live lodging credentials and sign-off are still required.</p>
        {!runs.length ? (
          <p className="mt-4 text-[14px] text-[#6b7785]">No finalised pay runs yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#ebecf0] dark:divide-border">
            {runs.map((r) => {
              const latest = latestByRun.get(r.id);
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-[14px] font-medium text-[#172b4d] dark:text-foreground">Pay date {r.payDate.slice(0, 10)}</p>
                    <p className="text-[13px] text-[#6b7785]">
                      {latest ? (
                        <>
                          {latest.label} · <span className="font-medium">{latest.status}</span>
                          {latest.rejectionReason ? ` — ${latest.rejectionReason}` : ""}
                        </>
                      ) : (
                        "No sandbox STP submission yet"
                      )}
                    </p>
                  </div>
                  <StpSandboxActions
                    payRunId={r.id}
                    latestStatus={latest?.status}
                    latestProviderRef={latest?.providerRef}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </XeroPanel>
    </>
  );
}
