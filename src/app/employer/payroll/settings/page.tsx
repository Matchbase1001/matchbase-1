import type { Metadata } from "next";
import Link from "next/link";
import { Info, Lock, X } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { XeroPageHeader, XeroPanel } from "@/components/payroll/payroll-chrome";
import {
  PayrollSettingsHelpBanner,
  PayrollSettingsTabs,
  RowMenu,
  SettingsHistory,
  SettingsOutlineButton,
  SettingsSelect,
} from "@/components/payroll/payroll-settings-shell";
import { formatHolidayDate, holidaysForGroup, HOLIDAY_GROUPS, type HolidayGroup } from "@/lib/payroll/au-holidays";
import type { PayRun, PaySchedule } from "@/lib/domain/workforce";
import {
  DEMO_PAYROLL_BANK,
  GL_ACCOUNT_OPTIONS,
  defaultEarningsPayItems,
  parseSettingsTab,
  schedulePeriodPreview,
  superFundsFromProfiles,
} from "@/lib/payroll/settings-defaults";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Payroll settings · Payroll" };

const PAY_ITEM_NAV = [
  { id: "earnings", label: "Earnings" },
  { id: "deductions", label: "Deductions" },
  { id: "reimbursements", label: "Reimbursements" },
  { id: "leave", label: "Leave" },
] as const;

export default async function PayrollSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; group?: string; items?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const sp = await searchParams;
  const tab = parseSettingsTab(sp.tab);
  const holidayGroup = (HOLIDAY_GROUPS.some((g) => g.id === sp.group) ? sp.group : "all") as HolidayGroup | "all";
  const payItemsSection = PAY_ITEM_NAV.some((n) => n.id === sp.items) ? sp.items! : "earnings";

  const state = wf(db());
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const profiles = (state.payrollProfiles ?? []).filter((p) => p.orgId === ctx.org.id);
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id);
  const funds = superFundsFromProfiles(profiles);
  const earnings = defaultEarningsPayItems(profiles);
  const holidays = holidaysForGroup(holidayGroup);

  const initials = ctx.user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const connection = payrollConnectionSummary(getActivePayrollProvider());

  return (
    <>
      <XeroPageHeader title="Payroll settings" />
      <div className="mb-4 rounded-lg border border-[#dfe1e6] bg-white px-4 py-3 text-[14px] text-[#172b4d] dark:border-border dark:bg-surface dark:text-foreground">
        <p className="font-semibold">Provider: {connection.headline}</p>
        <p className="mt-1 text-[#6b7785] dark:text-muted-foreground">{connection.detail}</p>
        <p className="mt-1 text-[13px] text-[#6b7785] dark:text-muted-foreground">Status: {connection.status}. Live OAuth/API connection is not configured in this build.</p>
      </div>
      <PayrollSettingsHelpBanner />
      <PayrollSettingsTabs active={tab} />

      {tab === "organisation" ? <OrganisationTab /> : null}
      {tab === "pay-frequencies" ? <PayFrequenciesTab schedules={schedules} runs={runs} /> : null}
      {tab === "holidays" ? <HolidaysTab group={holidayGroup} holidays={holidays} /> : null}
      {tab === "pay-items" ? (
        <PayItemsTab section={payItemsSection} earnings={earnings} />
      ) : null}
      {tab === "superannuation" ? <SuperannuationTab funds={funds} /> : null}
      {tab === "automatic-superannuation" ? (
        <AutomaticSuperTab
          abn={ctx.org.abn}
          legalName={ctx.org.legalName ?? ctx.org.name}
          userName={ctx.user.name}
          userEmail={ctx.user.email}
          initials={initials}
        />
      ) : null}
    </>
  );
}

function OrganisationTab() {
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-[#0747a6] px-4 py-3 text-white">
        <p className="text-[14px] font-medium">Need to finish setting up payroll?</p>
        <div className="flex items-center gap-3">
          <Link
            href="/employer/payroll/employees"
            className="inline-flex h-8 items-center rounded-md bg-white px-3 text-[13px] font-semibold text-[#0747a6]"
          >
            Continue setup
          </Link>
          <span className="inline-flex items-center gap-1 text-[13px] text-white/90">
            Close
            <X className="size-3.5" aria-hidden />
          </span>
        </div>
      </div>

      <XeroPanel className="p-5 sm:p-6">
        <h2 className="mb-4 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Organisation</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SettingsSelect id="bankAccount" label="Bank Account" options={GL_ACCOUNT_OPTIONS.bank} />
          <SettingsSelect id="payg" label="PAYG Liability Account" options={GL_ACCOUNT_OPTIONS.payg} />
          <SettingsSelect id="wagesExpense" label="Wages Expense Account" options={GL_ACCOUNT_OPTIONS.wagesExpense} />
          <SettingsSelect id="wagesPayable" label="Wages Payable Account" options={GL_ACCOUNT_OPTIONS.wagesPayable} />
          <SettingsSelect
            id="superLiability"
            label="Superannuation Liability Account"
            options={GL_ACCOUNT_OPTIONS.superLiability}
          />
          <SettingsSelect
            id="superExpense"
            label="Superannuation Expense Account"
            options={GL_ACCOUNT_OPTIONS.superExpense}
          />
        </div>

        <h2 className="mt-8 mb-4 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Payroll Tracking</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SettingsSelect id="employeeGroups" label="Employee Groups (optional)" options={["None"]} />
          <SettingsSelect id="timesheetCategories" label="Timesheet Categories (optional)" options={["None"]} />
        </div>

        <h2 className="mt-8 mb-3 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Payslip Options</h2>
        <div className="space-y-2.5">
          <label className="flex items-center gap-2.5 text-[14px] text-[#172b4d] dark:text-foreground">
            <input type="checkbox" defaultChecked className="size-4 rounded border-[#dfe1e6]" />
            Show Annual Salary
          </label>
          <label className="flex items-center gap-2.5 text-[14px] text-[#172b4d] dark:text-foreground">
            <input type="checkbox" className="size-4 rounded border-[#dfe1e6]" />
            Show Employment Basis
          </label>
        </div>

        <h2 className="mt-8 mb-3 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Company Logo</h2>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-20 items-center justify-center rounded border border-dashed border-[#dfe1e6] bg-[#fafbfc] text-[12px] text-[#6b7785] dark:border-border">
            Logo
          </div>
          <div>
            <p className="text-[13px] text-[#6b7785]">Your company logo will be used on things like payslips. (optional)</p>
            <button
              type="button"
              className="mt-2 inline-flex h-9 items-center rounded-md border border-[#0052cc] bg-white px-3 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary"
            >
              Upload Logo
            </button>
          </div>
        </div>

        <div className="mt-8 flex justify-end gap-2 border-t border-[#ebecf0] pt-4 dark:border-border">
          <Link
            href="/employer/payroll"
            className="inline-flex h-9 items-center rounded-md border border-[#dfe1e6] bg-white px-3.5 text-[14px] font-medium text-[#172b4d] dark:border-border dark:text-foreground"
          >
            Close
          </Link>
          <button
            type="button"
            className="inline-flex h-9 items-center rounded-md bg-[#00875a] px-3.5 text-[14px] font-medium text-white hover:bg-[#006644]"
          >
            Save
          </button>
        </div>
      </XeroPanel>
      <SettingsHistory />
    </>
  );
}

function PayFrequenciesTab({ schedules, runs }: { schedules: PaySchedule[]; runs: PayRun[] }) {
  return (
    <>
      <XeroPanel>
        <div className="flex items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
          <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Pay Frequencies</h2>
          <SettingsOutlineButton>Add</SettingsOutlineButton>
        </div>
        {!schedules.length ? (
          <p className="px-4 py-10 text-center text-[14px] text-[#6b7785]">No pay frequencies yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-3 py-3 font-medium">Pay Period</th>
                  <th className="px-3 py-3 font-medium">Next Pay Period</th>
                  <th className="px-3 py-3 font-medium">Next Payment Date</th>
                  <th className="w-10 px-2 py-3" />
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => {
                  const preview = schedulePeriodPreview(s, runs);
                  return (
                    <tr key={s.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                      <td className="px-4 py-3">
                        <span className="font-medium text-[#0052cc] dark:text-primary">{s.label}</span>
                      </td>
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{preview.payPeriod}</td>
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{preview.nextPayPeriod}</td>
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{preview.nextPaymentDate}</td>
                      <td className="px-2 py-3 text-right">
                        <RowMenu />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </XeroPanel>
      <SettingsHistory />
    </>
  );
}

function HolidaysTab({
  group,
  holidays,
}: {
  group: HolidayGroup | "all";
  holidays: ReturnType<typeof holidaysForGroup>;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#dfe1e6] px-4 py-4 dark:border-border">
        <div>
          <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Set up your holidays</h2>
          <p className="mt-1 text-[13px] text-[#6b7785]">
            Holidays help us be more accurate when calculating leave for your employees.
          </p>
        </div>
        <SettingsOutlineButton>Add Holiday</SettingsOutlineButton>
      </div>
      <div className="flex min-h-[420px] flex-col md:flex-row">
        <aside className="w-full shrink-0 border-b border-[#dfe1e6] md:w-[240px] md:border-r md:border-b-0 dark:border-border">
          <ul className="py-2">
            {HOLIDAY_GROUPS.filter((g) => g.id === "all").map((g) => {
              const active = g.id === group;
              return (
                <li key={g.id}>
                  <Link
                    href={`/employer/payroll/settings?tab=holidays&group=${g.id}`}
                    className={cn(
                      "block px-4 py-2 text-[14px]",
                      active
                        ? "bg-[#deebff] font-medium text-[#0052cc] dark:bg-primary-soft dark:text-primary"
                        : "text-[#172b4d] hover:bg-[#f4f5f7] dark:text-foreground dark:hover:bg-neutral-bg",
                    )}
                  >
                    {g.label}
                  </Link>
                </li>
              );
            })}
            <li>
              <p className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-[#6b7785] uppercase">
                Filter by group
              </p>
            </li>
            {HOLIDAY_GROUPS.filter((g) => g.id !== "all").map((g) => {
              const active = g.id === group;
              return (
                <li key={g.id}>
                  <Link
                    href={`/employer/payroll/settings?tab=holidays&group=${g.id}`}
                    className={cn(
                      "block px-4 py-2 text-[14px]",
                      active
                        ? "bg-[#deebff] font-medium text-[#0052cc] dark:bg-primary-soft dark:text-primary"
                        : "text-[#172b4d] hover:bg-[#f4f5f7] dark:text-foreground dark:hover:bg-neutral-bg",
                    )}
                  >
                    {g.label}
                  </Link>
                </li>
              );
            })}
            <li>
              <span className="mt-2 block px-4 py-2 text-[14px] font-medium text-[#0052cc] dark:text-primary">
                Add Group
              </span>
            </li>
          </ul>
        </aside>
        <div className="min-w-0 flex-1 overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-3 py-3 font-medium">
                  Date
                  <span className="ml-1 text-[11px]" aria-hidden>
                    ↑
                  </span>
                </th>
                <th className="w-10 px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {holidays.map((h) => (
                <tr key={h.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                  <td className="px-4 py-3 text-[#172b4d] dark:text-foreground">{h.name}</td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{formatHolidayDate(h.date)}</td>
                  <td className="px-2 py-3 text-right">
                    <button
                      type="button"
                      className="inline-flex size-7 items-center justify-center rounded text-[#6b7785] hover:bg-[#f4f5f7]"
                      aria-label={`Remove ${h.name}`}
                    >
                      <X className="size-3.5" aria-hidden />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function PayItemsTab({
  section,
  earnings,
}: {
  section: string;
  earnings: ReturnType<typeof defaultEarningsPayItems>;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface">
      <div className="flex min-h-[480px] flex-col md:flex-row">
        <aside className="w-full shrink-0 border-b border-[#dfe1e6] md:w-[200px] md:border-r md:border-b-0 dark:border-border">
          <ul className="py-2">
            {PAY_ITEM_NAV.map((n) => {
              const active = n.id === section;
              return (
                <li key={n.id}>
                  <Link
                    href={`/employer/payroll/settings?tab=pay-items&items=${n.id}`}
                    className={cn(
                      "block px-4 py-2.5 text-[14px]",
                      active
                        ? "bg-[#deebff] font-medium text-[#0052cc] dark:bg-primary-soft dark:text-primary"
                        : "text-[#172b4d] hover:bg-[#f4f5f7] dark:text-foreground",
                    )}
                  >
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </aside>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
            <h2 className="text-[16px] font-semibold capitalize text-[#172b4d] dark:text-foreground">{section}</h2>
            <SettingsOutlineButton>Add</SettingsOutlineButton>
          </div>

          {section === "earnings" ? (
            <>
              <div className="m-4 rounded-md border border-[#b3d4ff] bg-[#deebff]/50 px-4 py-3 dark:border-primary/40 dark:bg-primary-soft/40">
                <p className="text-[14px] font-semibold text-[#172b4d] dark:text-foreground">
                  Qualifying earnings for Payday super
                </p>
                <p className="mt-1 text-[13px] text-[#42526e] dark:text-muted-foreground">
                  Review which earnings attract superannuation under the synthetic rule pack.
                </p>
                <div className="mt-2 flex justify-end">
                  <Link
                    href="/employer/payroll/super"
                    className="text-[13px] font-medium text-[#0052cc] hover:underline dark:text-primary"
                  >
                    Go to review tool
                  </Link>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                      <th className="px-4 py-3 font-medium">Earnings Name</th>
                      <th className="px-3 py-3 font-medium">Earnings Category</th>
                      <th className="px-3 py-3 font-medium">Rate</th>
                      <th className="px-3 py-3 font-medium">Account</th>
                      <th className="px-3 py-3 font-medium">Reportable as W1</th>
                      <th className="w-10 px-2 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {earnings.map((row) => (
                      <tr key={row.name} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                        <td className="px-4 py-3 font-medium text-[#0052cc] dark:text-primary">{row.name}</td>
                        <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.category}</td>
                        <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.rate}</td>
                        <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{row.account}</td>
                        <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">
                          {row.reportableAsW1 ? "Yes" : "No"}
                        </td>
                        <td className="px-2 py-3 text-right">
                          <RowMenu />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center gap-2 border-t border-[#ebecf0] px-4 py-3 dark:border-border">
                <span className="relative inline-flex h-5 w-9 items-center rounded-full bg-[#dfe1e6]">
                  <span className="size-4 translate-x-0.5 rounded-full bg-white shadow" />
                </span>
                <span className="text-[13px] text-[#6b7785]">Show inactive items</span>
              </div>
            </>
          ) : (
            <p className="px-4 py-12 text-center text-[14px] text-[#6b7785]">
              No {section} configured in this demo. Earnings are driven by timesheet rates and the synthetic rule pack.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function SuperannuationTab({ funds }: { funds: ReturnType<typeof superFundsFromProfiles> }) {
  return (
    <>
      <XeroPanel>
        <div className="flex items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
          <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Superannuation</h2>
          <SettingsOutlineButton>Add Superannuation Fund</SettingsOutlineButton>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-[14px]">
            <thead>
              <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-3 py-3 font-medium">Type</th>
                <th className="px-3 py-3 font-medium">SPIN/USI</th>
                <th className="px-3 py-3 font-medium">Auto Migrated Fund</th>
                <th className="px-3 py-3 font-medium">Employer Number</th>
                <th className="w-10 px-2 py-3" />
              </tr>
            </thead>
            <tbody>
              {funds.map((f) => (
                <tr key={f.name} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2 text-[#172b4d] dark:text-foreground">
                      {f.locked ? <Lock className="size-3.5 shrink-0 text-[#6b7785]" aria-hidden /> : null}
                      {f.name}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{f.type}</td>
                  <td className="px-3 py-3 tabular-nums text-[#172b4d] dark:text-foreground">{f.usi}</td>
                  <td className="px-3 py-3 text-[#6b7785]">—</td>
                  <td className="px-3 py-3 text-[#6b7785]">—</td>
                  <td className="px-2 py-3 text-right">
                    <RowMenu />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </XeroPanel>
      <SettingsHistory />
    </>
  );
}

function AutomaticSuperTab({
  abn,
  legalName,
  userName,
  userEmail,
  initials,
}: {
  abn?: string;
  legalName: string;
  userName: string;
  userEmail: string;
  initials: string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface">
      <div className="flex flex-col lg:flex-row">
        <aside className="w-full shrink-0 border-b border-[#dfe1e6] p-5 lg:w-[280px] lg:border-r lg:border-b-0 dark:border-border">
          <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Registered organisation details</h2>
          <dl className="mt-4 space-y-3 text-[14px]">
            <div>
              <dt className="text-[12px] text-[#6b7785]">ABN</dt>
              <dd className="mt-0.5 tabular-nums text-[#172b4d] dark:text-foreground">{abn ?? "Not set"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#6b7785]">Legal/Trading name</dt>
              <dd className="mt-0.5 text-[#172b4d] dark:text-foreground">{legalName}</dd>
            </div>
          </dl>
          <p className="mt-6 text-[12px] leading-relaxed text-[#6b7785]">
            The registered details can be changed in the{" "}
            <Link href="/employer/settings" className="text-[#0052cc] hover:underline dark:text-primary">
              Organisation settings
            </Link>
            .
          </p>
        </aside>

        <div className="min-w-0 flex-1 p-5 sm:p-6">
          <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
            Who approves the superannuation payments?
          </h2>
          <div className="mt-3 flex items-start gap-3 rounded-md border border-[#dfe1e6] p-4 dark:border-border">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#6554c0] text-[13px] font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0 text-[14px]">
              <p className="font-semibold text-[#172b4d] dark:text-foreground">{userName}</p>
              <p className="text-[#6b7785]">{userEmail}</p>
            </div>
          </div>
          <p className="mt-3 flex gap-2 text-[13px] text-[#6b7785]">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Primary authoriser is displayed. Edit registration details to review all authoriser details, edit, or add
            authorisers.
          </p>

          <h2 className="mt-8 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
            Which bank account do you make payments from?
          </h2>
          <div className="mt-3 flex items-center gap-3 rounded-md border border-[#dfe1e6] p-4 dark:border-border">
            <div className="flex size-10 shrink-0 items-center justify-center rounded bg-[#0052cc] text-[11px] font-bold text-white">
              {DEMO_PAYROLL_BANK.bankLabel}
            </div>
            <div className="min-w-0 text-[14px]">
              <p className="font-medium text-[#172b4d] dark:text-foreground">{DEMO_PAYROLL_BANK.accountName}</p>
              <p className="text-[#6b7785]">{DEMO_PAYROLL_BANK.bsbAccount}</p>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3 border-t border-[#ebecf0] pt-4 sm:flex-row sm:items-end sm:justify-between dark:border-border">
            <p className="max-w-xl text-[12px] leading-relaxed text-[#6b7785]">
              Automatic superannuation settings can only be updated by the subscriber or the current superannuation
              authoriser. Any saved changes will only apply to new payments.
            </p>
            <button
              type="button"
              className="inline-flex h-9 shrink-0 items-center rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:bg-[#0747a6] dark:bg-primary"
            >
              Edit
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
