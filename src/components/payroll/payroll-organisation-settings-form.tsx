"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import type { PayrollOrgSettings } from "@/lib/domain/types";
import { GL_ACCOUNT_OPTIONS } from "@/lib/payroll/settings-defaults";
import { updatePayrollOrgSettings } from "@/server/actions/payroll-settings";
import { XeroPanel } from "@/components/payroll/payroll-chrome";
import {
  SaveStatusLine,
  SettingsHistory,
  SettingsSelect,
} from "@/components/payroll/payroll-settings-shell";

type FormValues = Pick<
  PayrollOrgSettings,
  | "bankAccount"
  | "payg"
  | "wagesExpense"
  | "wagesPayable"
  | "superLiability"
  | "superExpense"
  | "employeeGroups"
  | "timesheetCategories"
  | "showAnnualSalary"
  | "showEmploymentBasis"
>;

function toForm(settings: PayrollOrgSettings): FormValues {
  return {
    bankAccount: settings.bankAccount,
    payg: settings.payg,
    wagesExpense: settings.wagesExpense,
    wagesPayable: settings.wagesPayable,
    superLiability: settings.superLiability,
    superExpense: settings.superExpense,
    employeeGroups: settings.employeeGroups,
    timesheetCategories: settings.timesheetCategories,
    showAnnualSalary: settings.showAnnualSalary,
    showEmploymentBasis: settings.showEmploymentBasis,
  };
}

export function PayrollOrganisationSettingsForm({
  initial,
  canManage,
}: {
  initial: PayrollOrgSettings;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [values, setValues] = useState(() => toForm(initial));
  const [baseline, setBaseline] = useState(() => toForm(initial));
  const [setupHidden, setSetupHidden] = useState(initial.setupBannerHidden);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(
    initial.updatedAt ? initial.updatedAt.slice(0, 19).replace("T", " ") : null,
  );
  const [history, setHistory] = useState(initial.history);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(baseline), [values, baseline]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const save = () => {
    if (!canManage) {
      setError("You need payroll:manage_data or settings:manage to save.");
      return;
    }
    if (!dirty) return;
    start(async () => {
      setError(null);
      const res = await updatePayrollOrgSettings(values);
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      const at = new Date().toISOString();
      setBaseline(values);
      setSavedAt(at.slice(0, 19).replace("T", " "));
      setHistory((prev) => [
        {
          at,
          byUserId: "me",
          byName: "You",
          detail: (res.data?.changedKeys ?? []).join(", ") || "organisation settings",
        },
        ...prev,
      ]);
      toast.success(res.data?.changedKeys?.length ? "Payroll settings saved" : "No changes to save");
      router.refresh();
    });
  };

  return (
    <>
      {!setupHidden ? (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-[#0747a6] px-4 py-3 text-white">
          <p className="text-[14px] font-medium">Need to finish setting up payroll?</p>
          <div className="flex items-center gap-3">
            <Link
              href="/employer/payroll/employees"
              className="inline-flex h-8 items-center rounded-md bg-white px-3 text-[13px] font-semibold text-[#0747a6]"
            >
              Continue setup
            </Link>
            <button
              type="button"
              disabled={pending || !canManage}
              onClick={() => {
                const prev = setupHidden;
                setSetupHidden(true);
                start(async () => {
                  const res = await updatePayrollOrgSettings({ setupBannerHidden: true });
                  if (!res.ok) {
                    setSetupHidden(prev);
                    toast.error(res.error);
                    return;
                  }
                  router.refresh();
                });
              }}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] text-white/90 hover:bg-white/10 disabled:opacity-60"
            >
              Close
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}

      <XeroPanel className="p-5 sm:p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Organisation</h2>
            <SaveStatusLine pending={pending} dirty={dirty} error={error} savedAt={savedAt} />
          </div>
          {!canManage ? (
            <p className="mb-4 rounded-md border border-[#ffc400]/50 bg-[#FFFAE6] px-3 py-2 text-[13px] text-[#172b4d]">
              View only — saving requires payroll:manage_data or settings:manage.
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <SettingsSelect
              id="bankAccount"
              label="Bank Account"
              options={GL_ACCOUNT_OPTIONS.bank}
              value={values.bankAccount}
              disabled={!canManage || pending}
              onChange={(v) => set("bankAccount", v)}
            />
            <SettingsSelect
              id="payg"
              label="PAYG Liability Account"
              options={GL_ACCOUNT_OPTIONS.payg}
              value={values.payg}
              disabled={!canManage || pending}
              onChange={(v) => set("payg", v)}
            />
            <SettingsSelect
              id="wagesExpense"
              label="Wages Expense Account"
              options={GL_ACCOUNT_OPTIONS.wagesExpense}
              value={values.wagesExpense}
              disabled={!canManage || pending}
              onChange={(v) => set("wagesExpense", v)}
            />
            <SettingsSelect
              id="wagesPayable"
              label="Wages Payable Account"
              options={GL_ACCOUNT_OPTIONS.wagesPayable}
              value={values.wagesPayable}
              disabled={!canManage || pending}
              onChange={(v) => set("wagesPayable", v)}
            />
            <SettingsSelect
              id="superLiability"
              label="Superannuation Liability Account"
              options={GL_ACCOUNT_OPTIONS.superLiability}
              value={values.superLiability}
              disabled={!canManage || pending}
              onChange={(v) => set("superLiability", v)}
            />
            <SettingsSelect
              id="superExpense"
              label="Superannuation Expense Account"
              options={GL_ACCOUNT_OPTIONS.superExpense}
              value={values.superExpense}
              disabled={!canManage || pending}
              onChange={(v) => set("superExpense", v)}
            />
          </div>

          <h2 className="mt-8 mb-4 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Payroll Tracking</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingsSelect
              id="employeeGroups"
              label="Employee Groups (optional)"
              options={["None"]}
              value={values.employeeGroups}
              disabled={!canManage || pending}
              onChange={(v) => set("employeeGroups", v)}
            />
            <SettingsSelect
              id="timesheetCategories"
              label="Timesheet Categories (optional)"
              options={["None"]}
              value={values.timesheetCategories}
              disabled={!canManage || pending}
              onChange={(v) => set("timesheetCategories", v)}
            />
          </div>

          <h2 className="mt-8 mb-3 text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Payslip Options</h2>
          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 text-[14px] text-[#172b4d] dark:text-foreground">
              <input
                type="checkbox"
                checked={values.showAnnualSalary}
                disabled={!canManage || pending}
                onChange={(e) => set("showAnnualSalary", e.target.checked)}
                className="size-4 rounded border-[#dfe1e6]"
              />
              Show Annual Salary
            </label>
            <label className="flex items-center gap-2.5 text-[14px] text-[#172b4d] dark:text-foreground">
              <input
                type="checkbox"
                checked={values.showEmploymentBasis}
                disabled={!canManage || pending}
                onChange={(e) => set("showEmploymentBasis", e.target.checked)}
                className="size-4 rounded border-[#dfe1e6]"
              />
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
                disabled
                title="Unavailable in demo"
                className="mt-2 inline-flex h-9 cursor-not-allowed items-center rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 text-[14px] font-medium text-[#6b7785] opacity-80"
              >
                Upload Logo
                <span className="sr-only"> (Unavailable in demo)</span>
              </button>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-end gap-2 border-t border-[#ebecf0] pt-4 dark:border-border">
            <SaveStatusLine pending={pending} dirty={dirty} error={error} savedAt={savedAt} />
            <Link
              href="/employer/payroll"
              className="inline-flex h-9 items-center rounded-md border border-[#dfe1e6] bg-white px-3.5 text-[14px] font-medium text-[#172b4d] dark:border-border dark:text-foreground"
            >
              Close
            </Link>
            <button
              type="submit"
              disabled={!canManage || pending || !dirty}
              className="inline-flex h-9 items-center rounded-md bg-[#00875a] px-3.5 text-[14px] font-medium text-white hover:bg-[#006644] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </XeroPanel>
      <SettingsHistory history={history} />
    </>
  );
}
