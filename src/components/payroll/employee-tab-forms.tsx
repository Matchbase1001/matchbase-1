"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateEmployeeRecord } from "@/server/actions/workforce";
import { Field, FormSection, inputClass, selectClass } from "@/components/payroll/employee-form-styles";
import { AddressAutocomplete } from "@/components/payroll/address-autocomplete";
import { splitName } from "@/lib/payroll/display";

type Emp = {
  id: string;
  fullName: string;
  email: string;
  title?: string;
  middleName?: string;
  dateOfBirth?: string;
  gender?: string;
  mobile?: string;
  phone?: string;
  address?: string;
  roleTitle: string;
  startDate: string;
  inviteToSelfService?: boolean;
  emergencyContact?: { name?: string; relationship?: string; phone?: string; email?: string };
};

type Profile = {
  classification?: string;
  payScheduleId?: string;
  incomeType?: string;
  employmentBasis?: string;
  ordinaryEarningsRate?: string;
  residencyStatus?: "australian" | "foreign";
  taxScaleType?: string;
  taxDeclarationStatus: string;
  bankStatus: string;
  bankMasked?: string;
  bankStatementText?: string;
  bankAccountName?: string;
  superStatus: string;
  superFundLabel?: string;
};

function SaveBar({ pending, onCancel }: { pending: boolean; onCancel: () => void }) {
  return (
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" onClick={onCancel} className="h-9 rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 text-[14px] font-medium text-[#42526e] dark:border-border dark:bg-neutral-bg">
        Cancel
      </button>
      <button type="submit" disabled={pending} className="h-9 rounded-md bg-[#36b37e] px-4 text-[14px] font-medium text-white hover:brightness-95 disabled:opacity-60">
        {pending ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

export function DetailsTabForm({ employee }: { employee: Emp }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { firstName, lastName } = splitName(employee.fullName);
  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await updateEmployeeRecord({
            employeeId: employee.id,
            title: String(fd.get("title") || ""),
            firstName: String(fd.get("firstName") || ""),
            middleName: String(fd.get("middleName") || ""),
            lastName: String(fd.get("lastName") || ""),
            dateOfBirth: String(fd.get("dateOfBirth") || ""),
            jobTitle: String(fd.get("jobTitle") || ""),
            gender: String(fd.get("gender") || ""),
            address: String(fd.get("address") || ""),
            mobile: String(fd.get("mobile") || ""),
            phone: String(fd.get("phone") || ""),
            email: String(fd.get("email") || ""),
            inviteToSelfService: fd.get("invite") === "on",
            emergencyName: String(fd.get("emergencyName") || ""),
            emergencyRelationship: String(fd.get("emergencyRelationship") || ""),
            emergencyPhone: String(fd.get("emergencyPhone") || ""),
            emergencyEmail: String(fd.get("emergencyEmail") || ""),
          });
          if (res.ok) {
            toast.success("Details saved.");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <FormSection title="Basic information">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="title" optional>
            <input id="title" name="title" defaultValue={employee.title ?? ""} className={inputClass} />
          </Field>
          <Field label="First name" htmlFor="firstName">
            <input id="firstName" name="firstName" required defaultValue={firstName} className={inputClass} />
          </Field>
          <Field label="Middle name" htmlFor="middleName" optional>
            <input id="middleName" name="middleName" defaultValue={employee.middleName ?? ""} className={inputClass} />
          </Field>
          <Field label="Last name" htmlFor="lastName">
            <input id="lastName" name="lastName" required defaultValue={lastName} className={inputClass} />
          </Field>
        </div>
        <Field label="Date of birth" htmlFor="dateOfBirth" optional>
          <input id="dateOfBirth" name="dateOfBirth" type="date" defaultValue={employee.dateOfBirth?.slice(0, 10) ?? ""} className={inputClass} />
        </Field>
        <Field label="Job title" htmlFor="jobTitle" optional>
          <input id="jobTitle" name="jobTitle" defaultValue={employee.roleTitle} className={inputClass} />
        </Field>
        <Field label="Gender" htmlFor="gender" optional>
          <input id="gender" name="gender" defaultValue={employee.gender ?? ""} className={inputClass} />
        </Field>
      </FormSection>
      <FormSection title="Contact information">
        <Field label="Address search" htmlFor="address" optional>
          <AddressAutocomplete id="address" name="address" defaultValue={employee.address ?? ""} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mobile number" htmlFor="mobile" optional>
            <input id="mobile" name="mobile" defaultValue={employee.mobile ?? ""} className={inputClass} />
          </Field>
          <Field label="Phone number" htmlFor="phone" optional>
            <input id="phone" name="phone" defaultValue={employee.phone ?? ""} className={inputClass} />
          </Field>
        </div>
        <Field label="Email" htmlFor="email">
          <input id="email" name="email" type="email" required defaultValue={employee.email} className={inputClass} />
        </Field>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" name="invite" defaultChecked={!!employee.inviteToSelfService} />
          Invite employee to Matchbase Me
        </label>
      </FormSection>
      <FormSection title="Emergency contact">
        <Field label="Name" htmlFor="emergencyName" optional>
          <input id="emergencyName" name="emergencyName" defaultValue={employee.emergencyContact?.name ?? ""} className={inputClass} />
        </Field>
        <Field label="Relationship" htmlFor="emergencyRelationship" optional>
          <input id="emergencyRelationship" name="emergencyRelationship" defaultValue={employee.emergencyContact?.relationship ?? ""} className={inputClass} />
        </Field>
        <Field label="Phone number" htmlFor="emergencyPhone" optional>
          <input id="emergencyPhone" name="emergencyPhone" defaultValue={employee.emergencyContact?.phone ?? ""} className={inputClass} />
        </Field>
        <Field label="Email" htmlFor="emergencyEmail" optional>
          <input id="emergencyEmail" name="emergencyEmail" defaultValue={employee.emergencyContact?.email ?? ""} className={inputClass} />
        </Field>
      </FormSection>
      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

export function EmploymentTabForm({
  employee,
  profile,
  schedules,
}: {
  employee: Emp;
  profile?: Profile;
  schedules: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await updateEmployeeRecord({
            employeeId: employee.id,
            employmentBasis: String(fd.get("employmentBasis") || ""),
            incomeType: String(fd.get("incomeType") || ""),
            startDate: String(fd.get("startDate") || ""),
            classification: String(fd.get("classification") || ""),
            payScheduleId: String(fd.get("payScheduleId") || ""),
            ordinaryEarningsRate: String(fd.get("ordinaryEarningsRate") || ""),
            jobTitle: String(fd.get("jobTitle") || ""),
            superFundLabel: String(fd.get("superFundLabel") || ""),
            superStatus: fd.get("superFundLabel") ? "provided_synthetic" : undefined,
          });
          if (res.ok) {
            toast.success("Employment saved.");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <h2 className="border-b border-[#dfe1e6] py-4 text-[16px] font-semibold dark:border-border">Employment information</h2>
      <FormSection title="Select employment type">
        <label className="flex gap-3 rounded-md border border-[#dfe1e6] p-3 dark:border-border">
          <input type="radio" name="kind" defaultChecked className="mt-1" readOnly />
          <span>
            <span className="font-semibold">Employee</span>
            <span className="mt-0.5 block text-[13px] text-[#6b7785]">An employee works in your business and is part of your business.</span>
          </span>
        </label>
      </FormSection>
      <FormSection title="Select income type">
        <Field label="Income type" htmlFor="incomeType">
          <select id="incomeType" name="incomeType" className={selectClass} defaultValue={profile?.incomeType ?? "Salary and wages"}>
            <option>Salary and wages</option>
            <option>Working holiday maker</option>
            <option>Closely held payees</option>
          </select>
        </Field>
        <Field label="Employment basis" htmlFor="employmentBasis">
          <select id="employmentBasis" name="employmentBasis" className={selectClass} defaultValue={profile?.employmentBasis ?? "Casual"}>
            <option>Full-time</option>
            <option>Part-time</option>
            <option>Casual</option>
          </select>
        </Field>
        <Field label="Job title" htmlFor="jobTitle" optional>
          <input id="jobTitle" name="jobTitle" defaultValue={employee.roleTitle} className={inputClass} />
        </Field>
      </FormSection>
      <FormSection title="Date and classification">
        <Field label="Start date" htmlFor="startDate">
          <input id="startDate" name="startDate" type="date" defaultValue={employee.startDate.slice(0, 10)} className={inputClass} />
        </Field>
        <Field label="Classification" htmlFor="classification" optional>
          <input id="classification" name="classification" placeholder="Enter award classification" defaultValue={profile?.classification ?? ""} className={inputClass} />
        </Field>
      </FormSection>
      <FormSection title="Payroll settings">
        <Field label="Pay frequency" htmlFor="payScheduleId">
          <select id="payScheduleId" name="payScheduleId" className={selectClass} defaultValue={profile?.payScheduleId ?? schedules[0]?.id ?? ""}>
            {schedules.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Ordinary earnings rate" htmlFor="ordinaryEarningsRate">
          <select id="ordinaryEarningsRate" name="ordinaryEarningsRate" className={selectClass} defaultValue={profile?.ordinaryEarningsRate ?? "Ordinary hours"}>
            <option>Ordinary hours</option>
            <option>Part Time</option>
            <option>Casual</option>
          </select>
        </Field>
      </FormSection>
      <FormSection title="Superannuation memberships">
        <Field label="Super fund (label only)" htmlFor="superFundLabel" optional hint="Demo stores fund name only — never member numbers.">
          <input id="superFundLabel" name="superFundLabel" defaultValue={profile?.superFundLabel ?? ""} placeholder="e.g. HOSTPLUS Superannuation Fund" className={inputClass} />
        </Field>
      </FormSection>
      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

export function TaxesTabForm({ employeeId, profile }: { employeeId: string; profile?: Profile }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await updateEmployeeRecord({
            employeeId,
            residencyStatus: (fd.get("residencyStatus") as "australian" | "foreign") || "australian",
            taxScaleType: String(fd.get("taxScaleType") || ""),
            taxDeclarationStatus: fd.get("taxRecorded") === "on" ? "provided_synthetic" : "missing",
          });
          if (res.ok) {
            toast.success("Tax details saved (status only — TFN not stored).");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <div className="flex items-center justify-between border-b border-[#dfe1e6] py-4 dark:border-border">
        <h2 className="text-[16px] font-semibold">Tax details</h2>
        <span className="text-[13px] text-[#0052cc] dark:text-primary">TFN never stored in demo</span>
      </div>
      <FormSection title="Tax file number">
        <label className="flex items-center gap-2 text-[14px]">
          <input type="checkbox" name="taxRecorded" defaultChecked={profile?.taxDeclarationStatus !== "missing"} />
          Tax declaration recorded (synthetic / status only)
        </label>
        <p className="text-[13px] text-[#6b7785]">Matchbase does not accept or store TFNs in this demo.</p>
      </FormSection>
      <FormSection title="Select residency status for tax purposes">
        <label className="flex items-center gap-2 text-[14px]">
          <input type="radio" name="residencyStatus" value="australian" defaultChecked={profile?.residencyStatus !== "foreign"} />
          Australian resident
        </label>
        <label className="flex items-center gap-2 text-[14px]">
          <input type="radio" name="residencyStatus" value="foreign" defaultChecked={profile?.residencyStatus === "foreign"} />
          Foreign resident
        </label>
      </FormSection>
      <FormSection title="Select tax scale">
        <Field label="Tax scale type" htmlFor="taxScaleType">
          <select id="taxScaleType" name="taxScaleType" className={selectClass} defaultValue={profile?.taxScaleType ?? "Regular"}>
            <option>Regular</option>
            <option>Working holiday maker</option>
            <option>No TFN quoted</option>
          </select>
        </Field>
      </FormSection>
      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

export function BankTabForm({ employeeId, profile, employeeName }: { employeeId: string; profile?: Profile; employeeName: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const bsb = String(fd.get("bsbMasked") || "").trim();
        start(async () => {
          const res = await updateEmployeeRecord({
            employeeId,
            bankStatementText: String(fd.get("statementText") || ""),
            bankAccountName: String(fd.get("accountName") || ""),
            bankMasked: bsb ? `BSB ${bsb}` : "",
            bankStatus: bsb || fd.get("accountName") ? "provided_synthetic" : "missing",
          });
          if (res.ok) {
            toast.success("Bank details saved (masked only).");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold">Bank Accounts</h2>
      </div>
      <div className="mb-3 flex justify-between text-[14px]">
        <span className="font-medium">Primary Bank Account</span>
        <span className="text-[#6b7785]">Masked BSB only — no account numbers</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Statement text" htmlFor="statementText">
          <input id="statementText" name="statementText" defaultValue={profile?.bankStatementText ?? ""} className={inputClass} />
        </Field>
        <Field label="Account name" htmlFor="accountName">
          <input id="accountName" name="accountName" defaultValue={profile?.bankAccountName ?? employeeName} className={inputClass} />
        </Field>
        <Field label="BSB (masked)" htmlFor="bsbMasked" hint="e.g. •••-006 — full numbers rejected">
          <input
            id="bsbMasked"
            name="bsbMasked"
            defaultValue={profile?.bankMasked?.replace(/^BSB\s*/i, "") ?? ""}
            placeholder="•••-000"
            className={inputClass}
          />
        </Field>
        <Field label="Account number" htmlFor="accountNumber" hint="Not stored in demo">
          <input id="accountNumber" disabled placeholder="••••••••" className={`${inputClass} opacity-60`} />
        </Field>
      </div>
      <p className="mt-3 text-[14px] text-[#0052cc] dark:text-primary">Add Another Bank Account (demo: primary only)</p>
      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

export function PayTemplateTab({
  ordinaryRate,
  ordinaryHours,
  saturdayHours,
  sundayHours,
}: {
  ordinaryRate: string;
  ordinaryHours: number;
  saturdayHours: number;
  sundayHours: number;
}) {
  return (
    <div className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface">
      <h2 className="mb-4 text-[16px] font-semibold">Pay Templates</h2>
      <p className="mb-4 text-[13px] text-[#6b7785]">
        Earnings lines mirror roster-derived rates. Hours below are this week’s totals from confirmed roster timesheets (read-only here).
      </p>
      <table className="w-full text-left text-[14px]">
        <thead>
          <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
            <th className="py-2 font-medium">Earnings Rate</th>
            <th className="py-2 text-right font-medium">Hours</th>
          </tr>
        </thead>
        <tbody>
          {[
            { rate: ordinaryRate || "Ordinary hours", hours: ordinaryHours },
            { rate: "Saturday", hours: saturdayHours },
            { rate: "Sunday", hours: sundayHours },
          ].map((row) => (
            <tr key={row.rate} className="border-b border-[#ebecf0] dark:border-border">
              <td className="py-2.5 font-medium text-[#0052cc] dark:text-primary">{row.rate}</td>
              <td className="py-2.5 text-right tabular-nums">{row.hours > 0 ? row.hours.toFixed(2) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="mt-3 text-[14px] font-medium text-[#0052cc] dark:text-primary">
        + Add Earnings Line
      </button>
      <div className="mt-6 border-t border-[#dfe1e6] pt-4 dark:border-border">
        <button type="button" className="text-[14px] font-medium text-[#0052cc] dark:text-primary">
          + Add Deduction Line
        </button>
      </div>
      <div className="mt-4 border-t border-[#dfe1e6] pt-4 dark:border-border">
        <button type="button" className="text-[14px] font-medium text-[#0052cc] dark:text-primary">
          + Add Superannuation Line
        </button>
      </div>
    </div>
  );
}
