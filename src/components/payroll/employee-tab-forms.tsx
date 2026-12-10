"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  addEmployeePayrollFile,
  addEmployeePayrollNote,
  deleteEmployeeRecord,
  endEmployeeEmployment,
  updateEmployeeRecord,
} from "@/server/actions/workforce";
import { X } from "lucide-react";
import { Field, FormSection, inputClass, selectClass } from "@/components/payroll/employee-form-styles";
import { DateField } from "@/components/ui/date-field";
import { AddressAutocomplete } from "@/components/payroll/address-autocomplete";
import { LeaveNewRequestButton } from "@/components/payroll/leave-new-request";
import { LeaveEmployerActions } from "@/components/workforce/actions";
import { Badge } from "@/components/ui/badge";
import { EARNINGS_RATES } from "@/lib/payroll/timesheet-week";
import { safeDateLabel, splitName } from "@/lib/payroll/display";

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
  endDate?: string;
  status?: string;
  terminationReason?: string;
  openingBalancesStartDate?: string;
  inviteToSelfService?: boolean;
  emergencyContact?: { name?: string; relationship?: string; phone?: string; email?: string };
};

const TERMINATION_REASON_OPTIONS = [
  { value: "voluntary_cessation", label: "Voluntary cessation" },
  { value: "ill_health", label: "Ill health" },
  { value: "deceased", label: "Deceased" },
  { value: "redundancy", label: "Redundancy" },
  { value: "dismissal", label: "Dismissal" },
  { value: "contract_cessation", label: "Contract cessation" },
  { value: "transfer", label: "Transfer" },
] as const;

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

function SaveBar({
  pending,
  onCancel,
  left,
}: {
  pending: boolean;
  onCancel: () => void;
  left?: React.ReactNode;
}) {
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#ebecf0] pt-4 dark:border-border">
      <div>{left}</div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="h-9 rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 text-[14px] font-medium text-[#42526e] dark:border-border dark:bg-neutral-bg">
          Cancel
        </button>
        <button type="submit" disabled={pending} className="h-9 rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:brightness-95 disabled:opacity-60 dark:bg-primary">
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

export function DetailsTabForm({ employee }: { employee: Emp }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmDelete, setConfirmDelete] = useState(false);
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
          <DateField id="dateOfBirth" name="dateOfBirth" defaultValue={employee.dateOfBirth?.slice(0, 10) ?? ""} className={inputClass} />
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
      <SaveBar
        pending={pending}
        onCancel={() => router.refresh()}
        left={
          confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2 text-[13px]">
              <span className="text-[#de350b]">Delete {employee.fullName}? This removes their People card.</span>
              <button
                type="button"
                disabled={pending}
                className="rounded-md bg-[#de350b] px-2.5 py-1.5 font-medium text-white disabled:opacity-60"
                onClick={() =>
                  start(async () => {
                    const res = await deleteEmployeeRecord(employee.id);
                    if (res.ok) {
                      toast.success("Employee deleted.");
                      router.push("/employer/payroll/employees");
                      router.refresh();
                    } else toast.error(res.error);
                  })
                }
              >
                Confirm delete
              </button>
              <button type="button" className="rounded-md border border-[#dfe1e6] px-2.5 py-1.5 dark:border-border" onClick={() => setConfirmDelete(false)}>
                Keep
              </button>
            </div>
          ) : (
            <button type="button" className="text-[14px] font-medium text-[#de350b] hover:underline" onClick={() => setConfirmDelete(true)}>
              Delete
            </button>
          )
        }
      />
    </form>
  );
}

function EndEmploymentModal({
  employeeId,
  employeeName,
  onClose,
}: {
  employeeId: string;
  employeeName: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal aria-labelledby="end-employment-title">
      <div className="w-full max-w-md rounded-lg bg-white shadow-xl dark:bg-surface">
        <div className="flex items-center justify-between border-b border-[#dfe1e6] px-5 py-4 dark:border-border">
          <h2 id="end-employment-title" className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">
            Set employment termination date
          </h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-[#6b7785] hover:bg-[#f4f5f7]" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <p className="text-[14px] text-[#6b7785]">
            {employeeName} will not appear in pay runs dated after the termination date. You can still access their past records.
          </p>
          <Field label="Termination date" htmlFor="terminationDate">
            <DateField id="terminationDate" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Reason for termination" htmlFor="terminationReason" hint="Termination details will be reported in the next pay run or finalisation">
            <select id="terminationReason" className={selectClass} value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Select reason</option>
              {TERMINATION_REASON_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex justify-end gap-2 border-t border-[#dfe1e6] px-5 py-4 dark:border-border">
          <button type="button" onClick={onClose} className="h-9 rounded-md border border-[#0052cc] px-3 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary">
            Cancel
          </button>
          <button
            type="button"
            disabled={pending || !date || !reason}
            className="h-9 rounded-md bg-[#de350b] px-3.5 text-[14px] font-medium text-white hover:brightness-95 disabled:opacity-50"
            onClick={() =>
              start(async () => {
                const res = await endEmployeeEmployment({
                  employeeId,
                  terminationDate: date,
                  reason: reason as (typeof TERMINATION_REASON_OPTIONS)[number]["value"],
                });
                if (res.ok) {
                  toast.success("Employment ended.");
                  onClose();
                  router.push("/employer/payroll/employees?tab=past");
                  router.refresh();
                } else toast.error(res.error);
              })
            }
          >
            {pending ? "Ending…" : "End employment"}
          </button>
        </div>
      </div>
    </div>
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
  const [endOpen, setEndOpen] = useState(false);
  const alreadyEnded = employee.status === "ended";

  return (
    <>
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
        {alreadyEnded ? (
          <p className="mt-4 rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 py-2 text-[14px] text-[#6b7785] dark:border-border dark:bg-surface-subtle">
            Employment ended {employee.endDate ? safeDateLabel(employee.endDate) : ""}
            {employee.terminationReason
              ? ` · ${TERMINATION_REASON_OPTIONS.find((o) => o.value === employee.terminationReason)?.label ?? employee.terminationReason}`
              : ""}
            . Past records remain available.
          </p>
        ) : null}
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
            <DateField id="startDate" name="startDate" defaultValue={employee.startDate.slice(0, 10)} className={inputClass} />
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
        <SaveBar
          pending={pending}
          onCancel={() => router.refresh()}
          left={
            alreadyEnded ? null : (
              <button type="button" className="text-[14px] font-medium text-[#de350b] hover:underline" onClick={() => setEndOpen(true)}>
                End employment
              </button>
            )
          }
        />
      </form>
      {endOpen ? <EndEmploymentModal employeeId={employee.id} employeeName={employee.fullName} onClose={() => setEndOpen(false)} /> : null}
    </>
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
  employeeId,
  ordinaryRate,
  superFundLabel,
  ordinaryHours,
  saturdayHours,
  sundayHours,
  savedTemplate,
}: {
  employeeId: string;
  ordinaryRate: string;
  superFundLabel?: string;
  ordinaryHours: number;
  saturdayHours: number;
  sundayHours: number;
  savedTemplate?: {
    earnings: { rate: string; hoursPerWeek: number }[];
    deductions: { label: string }[];
    reimbursements: { label: string }[];
  };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [lines, setLines] = useState<{ id: string; rate: string; hours: string }[]>(() => {
    if (savedTemplate?.earnings?.length) {
      return savedTemplate.earnings.map((e, i) => ({
        id: `e-${i}`,
        rate: e.rate,
        hours: e.hoursPerWeek > 0 ? e.hoursPerWeek.toFixed(2) : "",
      }));
    }
    return [
      { id: "ord", rate: ordinaryRate || "Part Time", hours: ordinaryHours > 0 ? ordinaryHours.toFixed(2) : "" },
      { id: "sat", rate: "Part Time Saturday", hours: saturdayHours > 0 ? saturdayHours.toFixed(2) : "" },
      { id: "sun", rate: "Part Time Sunday", hours: sundayHours > 0 ? sundayHours.toFixed(2) : "" },
    ];
  });
  const [deductions, setDeductions] = useState<{ id: string; label: string }[]>(() =>
    (savedTemplate?.deductions ?? []).map((d, i) => ({ id: `d-${i}`, label: d.label })),
  );
  const [reimbursements, setReimbursements] = useState<{ id: string; label: string }[]>(() =>
    (savedTemplate?.reimbursements ?? []).map((r, i) => ({ id: `r-${i}`, label: r.label })),
  );
  const [superLine, setSuperLine] = useState(superFundLabel ?? "HOSTPLUS Superannuation Fund - Basic - SGC");

  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const earnings = lines
            .filter((l) => l.rate.trim())
            .map((l) => ({
              rate: l.rate.trim(),
              hoursPerWeek: Number(l.hours) || 0,
            }));
          if (!earnings.length) {
            toast.error("Add at least one earnings rate before saving.");
            return;
          }
          const res = await updateEmployeeRecord({
            employeeId,
            ordinaryEarningsRate: earnings[0]!.rate,
            superFundLabel: superLine,
            superStatus: superLine.trim() ? "provided_synthetic" : "missing",
            payTemplate: {
              earnings,
              deductions: deductions.map((d) => ({ label: d.label.trim() })).filter((d) => d.label),
              reimbursements: reimbursements.map((r) => ({ label: r.label.trim() })).filter((r) => r.label),
            },
          });
          if (res.ok) {
            toast.success("Pay template saved.");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <h2 className="mb-4 text-[16px] font-semibold">Pay Templates</h2>
      <p className="mb-4 text-[13px] text-[#6b7785]">
        Contractual weekly pattern for display and setup. Hours here do not create payable timesheets and are not live award calculations.
      </p>

      <p className="mb-2 text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Earnings</p>
      <table className="w-full text-left text-[14px]">
        <thead>
          <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
            <th className="py-2 font-medium">Earnings Rate</th>
            <th className="w-28 py-2 text-right font-medium">Hours</th>
            <th className="w-10 py-2" />
          </tr>
        </thead>
        <tbody>
          {lines.map((row) => (
            <tr key={row.id} className="border-b border-[#ebecf0] dark:border-border">
              <td className="py-2 pr-2">
                <select
                  className={selectClass}
                  value={row.rate}
                  onChange={(e) => setLines((prev) => prev.map((l) => (l.id === row.id ? { ...l, rate: e.target.value } : l)))}
                >
                  {EARNINGS_RATES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-2">
                <input
                  className={`${inputClass} text-right`}
                  value={row.hours}
                  onChange={(e) => setLines((prev) => prev.map((l) => (l.id === row.id ? { ...l, hours: e.target.value } : l)))}
                  placeholder="0.00"
                />
              </td>
              <td className="py-2 text-center">
                <button
                  type="button"
                  className="text-[#6b7785] hover:text-[#de350b]"
                  aria-label="Remove earnings line"
                  onClick={() => setLines((prev) => prev.filter((l) => l.id !== row.id))}
                >
                  ×
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        className="mt-3 text-[14px] font-medium text-[#0052cc] dark:text-primary"
        onClick={() => setLines((prev) => [...prev, { id: `e-${Date.now()}`, rate: "Ordinary hours", hours: "" }])}
      >
        + Add Earnings Line
      </button>

      <div className="mt-6 border-t border-[#dfe1e6] pt-4 dark:border-border">
        <p className="mb-2 text-[13px] font-semibold">Deductions</p>
        {deductions.map((d) => (
          <div key={d.id} className="mb-2 flex gap-2">
            <input
              className={inputClass}
              value={d.label}
              onChange={(e) => setDeductions((prev) => prev.map((x) => (x.id === d.id ? { ...x, label: e.target.value } : x)))}
              placeholder="Deduction name"
            />
            <button type="button" className="text-[#6b7785]" onClick={() => setDeductions((prev) => prev.filter((x) => x.id !== d.id))}>
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-[14px] font-medium text-[#0052cc] dark:text-primary"
          onClick={() => setDeductions((prev) => [...prev, { id: `d-${Date.now()}`, label: "" }])}
        >
          + Add Deduction Line
        </button>
      </div>

      <div className="mt-6 border-t border-[#dfe1e6] pt-4 dark:border-border">
        <p className="mb-2 text-[13px] font-semibold">Superannuation Fund</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <input className={inputClass} value={superLine} onChange={(e) => setSuperLine(e.target.value)} placeholder="Fund name" />
          </div>
          <p className="pb-2 text-[13px] text-[#6b7785]">Percentage: Statutory Rate</p>
        </div>
        <button type="button" className="mt-3 text-[14px] font-medium text-[#0052cc] dark:text-primary" onClick={() => setSuperLine("")}>
          + Add Superannuation Line
        </button>
      </div>

      <div className="mt-6 border-t border-[#dfe1e6] pt-4 dark:border-border">
        <p className="mb-2 text-[13px] font-semibold">Reimbursements</p>
        {reimbursements.map((r) => (
          <div key={r.id} className="mb-2 flex gap-2">
            <input
              className={inputClass}
              value={r.label}
              onChange={(e) => setReimbursements((prev) => prev.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x)))}
              placeholder="Reimbursement"
            />
            <button type="button" className="text-[#6b7785]" onClick={() => setReimbursements((prev) => prev.filter((x) => x.id !== r.id))}>
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-[14px] font-medium text-[#0052cc] dark:text-primary"
          onClick={() => setReimbursements((prev) => [...prev, { id: `r-${Date.now()}`, label: "" }])}
        >
          + Add Reimbursement Line
        </button>
      </div>

      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

type LeaveRow = {
  id: string;
  kind: string;
  status: string;
  startsAt: string;
  endsAt: string;
};

export function LeaveTabPanel({
  employeeId,
  employeeName,
  leave,
  canApprove,
}: {
  employeeId: string;
  employeeName: string;
  leave: LeaveRow[];
  canApprove: boolean;
}) {
  const [view, setView] = useState<"current" | "history">("current");
  const [q, setQ] = useState("");
  const now = Date.now();

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const current = leave.filter((l) => {
      if (l.status === "withdrawn" || l.status === "declined") return false;
      const end = new Date(l.endsAt).getTime();
      return l.status === "pending" || Number.isNaN(end) || end >= now;
    });
    const history = leave.filter((l) => {
      const end = new Date(l.endsAt).getTime();
      return (
        l.status === "declined" ||
        l.status === "withdrawn" ||
        (!Number.isNaN(end) && end < now) ||
        (l.status === "approved" && !Number.isNaN(end) && end < now)
      );
    });
    const base = view === "current" ? current : history;
    if (!needle) return base;
    return base.filter((l) => `${l.kind} ${l.status}`.toLowerCase().includes(needle));
  }, [leave, now, q, view]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold">Leave Balances</h2>
          <button type="button" className="rounded-md border border-[#dfe1e6] px-3 py-1.5 text-[14px] font-medium dark:border-border">
            Assign Leave Type
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[13px] text-[#6b7785]">Annual Leave</p>
            <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">0 Hours</p>
          </div>
          <div>
            <p className="text-[13px] text-[#6b7785]">Personal (Sick/Carer&apos;s) Leave</p>
            <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">0 Hours</p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
          <div className="flex items-center gap-1 rounded-md border border-[#dfe1e6] p-0.5 dark:border-border">
            {(["current", "history"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`rounded px-3 py-1.5 text-[13px] font-medium capitalize ${
                  view === v ? "bg-[#deebff] text-[#0052cc] dark:bg-primary/15 dark:text-primary" : "text-[#6b7785]"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          <LeaveNewRequestButton employees={[{ id: employeeId, name: employeeName }]} variant="outline" />
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-[#ebecf0] px-4 py-2 dark:border-border">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search leave"
            className="h-9 min-w-[180px] flex-1 rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border"
          />
        </div>
        {!rows.length ? (
          <div className="px-4 py-10 text-center text-[14px] text-[#6b7785]">
            <p className="font-medium text-[#172b4d] dark:text-foreground">
              {view === "current" ? "No current leave to display" : "No leave history yet"}
            </p>
            <p className="mt-1">Add leave for one or more employees.</p>
            <div className="mt-4 flex justify-center">
              <LeaveNewRequestButton employees={[{ id: employeeId, name: employeeName }]} />
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
            {rows.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  {l.kind} · {safeDateLabel(l.startsAt)} – {safeDateLabel(l.endsAt)}
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone={l.status === "approved" ? "positive" : l.status === "declined" ? "danger" : "warning"}>{l.status}</Badge>
                  {l.status === "pending" && canApprove ? <LeaveEmployerActions leaveId={l.id} /> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-[#ebecf0] px-4 py-2 text-[12px] text-[#6b7785] dark:border-border">
          Showing {rows.length} {view === "current" ? "current" : "history"} leave {rows.length === 1 ? "record" : "records"}
        </p>
      </div>
    </div>
  );
}

export function OpeningBalancesTab({
  employeeId,
  firstName,
  startDate,
}: {
  employeeId: string;
  firstName: string;
  startDate: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [date, setDate] = useState(startDate.slice(0, 10));
  const [taxTotal, setTaxTotal] = useState("0.00");
  const [lines, setLines] = useState<Record<string, { id: string; label: string; amount: string }[]>>({
    Earnings: [],
    "Paid Leave": [],
    Deductions: [],
    Reimbursements: [],
    Superannuations: [],
  });

  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await updateEmployeeRecord({ employeeId, openingBalancesStartDate: date });
          if (res.ok) {
            toast.success("Opening balances saved.");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <h2 className="mb-2 text-[16px] font-semibold">Opening Balances</h2>
      <p className="mb-4 text-[14px] text-[#6b7785]">
        Use opening balances when migrating from another payroll system. Line amounts are demo-local until you finalise a pay run.
      </p>
      <label className="mb-1 block text-[13px] font-semibold">{firstName}&apos;s opening balances start date</label>
      <DateField className={inputClass} style={{ maxWidth: 280 }} value={date} onChange={(e) => setDate(e.target.value)} />
      <p className="mt-1 text-[12px] text-[#6b7785]">This should be the last payment date in the previous payroll system.</p>

      {(Object.keys(lines) as (keyof typeof lines)[]).map((section) => (
        <div key={section} className="mt-5 border-t border-[#ebecf0] pt-4 dark:border-border">
          <p className="mb-2 text-[14px] font-semibold">{section}</p>
          {lines[section].map((row) => (
            <div key={row.id} className="mb-2 grid gap-2 sm:grid-cols-[1fr_140px_auto]">
              <input
                className={inputClass}
                value={row.label}
                placeholder="Description"
                onChange={(e) =>
                  setLines((prev) => ({
                    ...prev,
                    [section]: prev[section].map((r) => (r.id === row.id ? { ...r, label: e.target.value } : r)),
                  }))
                }
              />
              <input
                className={`${inputClass} text-right`}
                value={row.amount}
                placeholder="0.00"
                onChange={(e) =>
                  setLines((prev) => ({
                    ...prev,
                    [section]: prev[section].map((r) => (r.id === row.id ? { ...r, amount: e.target.value } : r)),
                  }))
                }
              />
              <button
                type="button"
                className="text-[#6b7785]"
                onClick={() => setLines((prev) => ({ ...prev, [section]: prev[section].filter((r) => r.id !== row.id) }))}
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-[14px] font-medium text-[#0052cc] dark:text-primary"
            onClick={() =>
              setLines((prev) => ({
                ...prev,
                [section]: [...prev[section], { id: `${section}-${Date.now()}`, label: "", amount: "" }],
              }))
            }
          >
            + {section}
          </button>
        </div>
      ))}

      <div className="mt-5 border-t border-[#ebecf0] pt-4 dark:border-border">
        <p className="mb-2 text-[14px] font-semibold">Tax</p>
        <div className="flex max-w-sm items-center justify-between gap-3">
          <span className="text-[14px]">Total tax</span>
          <input className={`${inputClass} w-32 text-right`} value={taxTotal} onChange={(e) => setTaxTotal(e.target.value)} />
        </div>
      </div>

      <SaveBar pending={pending} onCancel={() => router.refresh()} />
    </form>
  );
}

export function FilesTabPanel({
  employeeId,
  files,
}: {
  employeeId: string;
  files: { id: string; name: string; uploadedAt: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");

  return (
    <div className="rounded-lg border border-[#dfe1e6] bg-white p-5 dark:border-border dark:bg-surface">
      <h2 className="text-[16px] font-semibold">Files</h2>
      <p className="mt-1 text-[13px] text-[#6b7785]">Files are only visible to payroll admins</p>

      {!files.length ? (
        <div className="mt-8 text-center">
          <p className="text-[14px] text-[#6b7785]">Your employee&apos;s files will live here. Upload files like contracts, tax documents or certifications.</p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
          {files.map((f) => (
            <li key={f.id} className="flex justify-between gap-3 py-2.5">
              <span className="font-medium text-[#0052cc] dark:text-primary">{f.name}</span>
              <span className="text-[#6b7785]">{safeDateLabel(f.uploadedAt)}</span>
            </li>
          ))}
        </ul>
      )}

      <form
        className="mt-6 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await addEmployeePayrollFile(employeeId, name);
            if (res.ok) {
              toast.success("File registered.");
              setName("");
              router.refresh();
            } else toast.error(res.error);
          });
        }}
      >
        <div className="min-w-[200px] flex-1">
          <label className="mb-1 block text-[13px] font-semibold" htmlFor="fileName">
            File name
          </label>
          <input id="fileName" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Employment contract.pdf" />
        </div>
        <button type="submit" disabled={pending || !name.trim()} className="h-10 rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white disabled:opacity-60 dark:bg-primary">
          {pending ? "Uploading…" : "Upload files"}
        </button>
      </form>
    </div>
  );
}

export function NotesTabPanel({
  employeeId,
  notes,
}: {
  employeeId: string;
  notes: { id: string; body: string; authorName: string; createdAt: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [body, setBody] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const filtered = notes.filter((n) => !q.trim() || `${n.body} ${n.authorName}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
        <h2 className="text-[16px] font-semibold">Notes</h2>
        <button
          type="button"
          className="rounded-md border border-[#0052cc] px-3 py-1.5 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary"
          onClick={() => setAdding(true)}
        >
          Add New Note
        </button>
      </div>
      <div className="border-b border-[#ebecf0] px-4 py-2 dark:border-border">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search notes"
          className="h-9 w-full max-w-md rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border"
        />
      </div>

      {adding ? (
        <form
          className="space-y-3 border-b border-[#ebecf0] px-4 py-4 dark:border-border"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const res = await addEmployeePayrollNote(employeeId, body);
              if (res.ok) {
                toast.success("Note added.");
                setBody("");
                setAdding(false);
                router.refresh();
              } else toast.error(res.error);
            });
          }}
        >
          <textarea
            className="min-h-[100px] w-full rounded-md border border-[#dfe1e6] p-3 text-[14px] dark:border-border"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write a note…"
            required
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="h-9 rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="submit" disabled={pending} className="h-9 rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white disabled:opacity-60 dark:bg-primary">
              {pending ? "Saving…" : "Save note"}
            </button>
          </div>
        </form>
      ) : null}

      {!filtered.length ? (
        <div className="px-4 py-12 text-center text-[14px] text-[#6b7785]">
          <p className="font-medium text-[#172b4d] dark:text-foreground">No notes added</p>
          <button type="button" className="mt-3 text-[14px] font-medium text-[#0052cc] dark:text-primary" onClick={() => setAdding(true)}>
            Add New Note
          </button>
        </div>
      ) : (
        <table className="w-full text-left text-[14px]">
          <thead>
            <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
              <th className="px-4 py-2 font-medium">Date / Time</th>
              <th className="px-3 py-2 font-medium">User</th>
              <th className="px-3 py-2 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {[...filtered].reverse().map((n) => (
              <tr key={n.id} className="border-b border-[#ebecf0] dark:border-border">
                <td className="px-4 py-2.5 whitespace-nowrap text-[#6b7785]">{safeDateLabel(n.createdAt)}</td>
                <td className="px-3 py-2.5">{n.authorName}</td>
                <td className="px-3 py-2.5">{n.body}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="px-4 py-2 text-[12px] text-[#6b7785]">Showing {filtered.length} Notes</p>
    </div>
  );
}
