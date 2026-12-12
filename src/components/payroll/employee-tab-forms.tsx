"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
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
import { AssignLeaveBalanceButton, LeaveNewRequestButton } from "@/components/payroll/leave-new-request";
import { formatLeaveHours } from "@/lib/workforce/leave-balance";
import { LeaveEmployerActions } from "@/components/workforce/actions";
import { Badge } from "@/components/ui/badge";
import { EARNINGS_RATES } from "@/lib/payroll/timesheet-week";
import { DEMO_SUPER_FUNDS } from "@/lib/payroll/settings-defaults";
import { HOLIDAY_GROUPS } from "@/lib/payroll/au-holidays";
import { deriveTaxScale, formatTfn, isValidTfn, maskTfn, STUDY_LOANS, TFN_EXEMPTIONS, tfnDigits, type MedicareLevy, type StudyLoan, type TaxResidency, type TfnExemptionId } from "@/lib/payroll/tfn";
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
  engagementType?: "employee" | "contractor";
  employmentBasis?: string;
  ordinaryEarningsRate?: string;
  employeeGroup?: string;
  holidayGroup?: string;
  includeHolidaysInPayslips?: boolean;
  canApproveLeave?: boolean;
  canApproveTimesheets?: boolean;
  defaultTimesheetApproverId?: string;
  residencyStatus?: "australian" | "foreign" | "working_holiday";
  tfn?: string;
  tfnExemptionReason?: TfnExemptionId;
  claimsTaxFreeThreshold?: boolean;
  studyLoans?: StudyLoan[];
  medicareLevy?: MedicareLevy;
  whmVisa?: "417" | "462";
  whmCountry?: string;
  taxScaleType?: string;
  taxDeclarationStatus: string;
  bankStatus: string;
  bankMasked?: string;
  bankStatementText?: string;
  bankAccountName?: string;
  superStatus: string;
  superFundLabel?: string;
  superMembershipNumber?: string;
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

const EMPLOYEE_INCOME_TYPES = ["Salary and wages", "Working holiday maker", "Closely held payees", "Seasonal worker"];
const CONTRACTOR_INCOME_TYPES = ["Voluntary agreement", "Labour hire", "Other specified payments"];
const EARNINGS_RATE_OPTIONS = ["Ordinary hours", "Part Time", "Casual", ...EARNINGS_RATES.filter((rate) => rate !== "Ordinary hours" && rate !== "Part Time")];

export function EmploymentTabForm({
  employee,
  profile,
  schedules,
  groups,
  approvers,
}: {
  employee: Emp;
  profile?: Profile;
  schedules: { id: string; label: string }[];
  groups: string[];
  approvers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [endOpen, setEndOpen] = useState(false);
  const alreadyEnded = employee.status === "ended";
  const [engagement, setEngagement] = useState<"employee" | "contractor">(profile?.engagementType ?? "employee");
  const incomeChoices = engagement === "contractor" ? CONTRACTOR_INCOME_TYPES : EMPLOYEE_INCOME_TYPES;
  const [incomeType, setIncomeType] = useState(profile?.incomeType && incomeChoices.includes(profile.incomeType) ? profile.incomeType : incomeChoices[0]!);
  const [employeeGroup, setEmployeeGroup] = useState(profile?.employeeGroup ?? "");
  const creatingGroup = employeeGroup === "__new";
  const knownGroups = profile?.employeeGroup && profile.employeeGroup !== "__new" && !groups.includes(profile.employeeGroup)
    ? [profile.employeeGroup, ...groups]
    : groups;
  const earningsRates = profile?.ordinaryEarningsRate && !EARNINGS_RATE_OPTIONS.includes(profile.ordinaryEarningsRate)
    ? [profile.ordinaryEarningsRate, ...EARNINGS_RATE_OPTIONS]
    : EARNINGS_RATE_OPTIONS;
  const firstName = employee.fullName.split(" ")[0] || employee.fullName;

  function chooseEngagement(next: "employee" | "contractor") {
    setEngagement(next);
    const choices = next === "contractor" ? CONTRACTOR_INCOME_TYPES : EMPLOYEE_INCOME_TYPES;
    setIncomeType((current) => (choices.includes(current) ? current : choices[0]!));
  }

  return (
    <>
      <form
        className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          const selectedGroup = String(fd.get("employeeGroup") || "");
          const createdGroup = String(fd.get("employeeGroupName") || "").trim();
          start(async () => {
            const res = await updateEmployeeRecord({
              employeeId: employee.id,
              engagementType: engagement,
              employmentBasis: engagement === "employee" ? String(fd.get("employmentBasis") || "") : "",
              incomeType,
              startDate: String(fd.get("startDate") || ""),
              classification: String(fd.get("classification") || ""),
              payScheduleId: String(fd.get("payScheduleId") || ""),
              employeeGroup: selectedGroup === "__new" ? createdGroup : selectedGroup,
              holidayGroup: String(fd.get("holidayGroup") || "") as "" | "act" | "nsw" | "nt" | "qld" | "sa" | "tas" | "vic" | "wa",
              includeHolidaysInPayslips: fd.get("includeHolidaysInPayslips") === "on",
              ordinaryEarningsRate: String(fd.get("ordinaryEarningsRate") || ""),
              canApproveLeave: fd.get("canApproveLeave") === "on",
              canApproveTimesheets: fd.get("canApproveTimesheets") === "on",
              defaultTimesheetApproverId: String(fd.get("defaultTimesheetApproverId") || ""),
              superFundLabel: String(fd.get("superFundLabel") || ""),
              superMembershipNumber: String(fd.get("superMembershipNumber") || ""),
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
          <p className="text-[13px] text-[#6b7785]">The type you select affects the tax details this person needs.</p>
          <div className="grid max-w-3xl gap-3 sm:grid-cols-2">
            <label className={`flex gap-3 rounded-md border p-3 ${engagement === "employee" ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <input type="radio" name="engagementType" className="mt-1" checked={engagement === "employee"} onChange={() => chooseEngagement("employee")} />
              <span>
                <span className="font-semibold">Employee</span>
                <span className="mt-0.5 block text-[13px] text-[#6b7785]">An employee works in your business and is part of your business.</span>
              </span>
            </label>
            <label className={`flex gap-3 rounded-md border p-3 ${engagement === "contractor" ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <input type="radio" name="engagementType" className="mt-1" checked={engagement === "contractor"} onChange={() => chooseEngagement("contractor")} />
              <span>
                <span className="font-semibold">Contractor</span>
                <span className="mt-0.5 block text-[13px] text-[#6b7785]">A contractor runs their own business.</span>
              </span>
            </label>
          </div>
        </FormSection>
        <FormSection title="Select income type">
          <p className="max-w-3xl text-[13px] text-[#6b7785]">
            The type you select affects the pay items that can be included in pay templates and pay runs, and which tax details should be provided.
          </p>
          <Field label="Income type" htmlFor="incomeType" className="max-w-xl">
            <select id="incomeType" name="incomeType" className={selectClass} value={incomeType} onChange={(e) => setIncomeType(e.target.value)}>
              {incomeChoices.map((choice) => (
                <option key={choice}>{choice}</option>
              ))}
            </select>
          </Field>
          {engagement === "employee" ? (
            <Field label="Employment basis" htmlFor="employmentBasis" className="max-w-xl">
              <select id="employmentBasis" name="employmentBasis" className={selectClass} defaultValue={profile?.employmentBasis ?? "Casual"}>
                <option>Full-time</option>
                <option>Part-time</option>
                <option>Casual</option>
              </select>
            </Field>
          ) : null}
        </FormSection>
        <FormSection title="">
          <Field label="Start date" htmlFor="startDate" hint="The date the employee commences paid work." className="max-w-xs">
            <DateField id="startDate" name="startDate" defaultValue={employee.startDate.slice(0, 10)} className={inputClass} />
          </Field>
        </FormSection>
        <FormSection title="">
          <Field label="Classification" htmlFor="classification" optional hint="If you record a classification, it is included on their payslip." className="max-w-xl">
            <input id="classification" name="classification" placeholder="Enter award classification" defaultValue={profile?.classification ?? ""} className={inputClass} />
          </Field>
        </FormSection>
        <FormSection title="">
          <Field
            label="Pay frequency"
            htmlFor="payScheduleId"
            hint={
              <>
                Pay frequencies can be updated in{" "}
                <Link href="/employer/payroll/settings?tab=pay-frequencies" className="text-[#0052cc] hover:underline dark:text-primary">
                  payroll settings
                </Link>
                .
              </>
            }
            className="max-w-xl"
          >
            <select id="payScheduleId" name="payScheduleId" className={selectClass} defaultValue={profile?.payScheduleId ?? ""}>
              <option value="">Select a pay frequency</option>
              {schedules.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        </FormSection>
        <FormSection title="">
          <Field label="Employee group" htmlFor="employeeGroup" optional hint="Create a group here, then select it for other employees." className="max-w-xl">
            <select id="employeeGroup" name="employeeGroup" className={selectClass} value={knownGroups.includes(employeeGroup) || employeeGroup === "__new" ? employeeGroup : ""} onChange={(e) => setEmployeeGroup(e.target.value)}>
              <option value="">Select group</option>
              {knownGroups.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
              <option value="__new">Create a group</option>
            </select>
          </Field>
          {creatingGroup ? (
            <Field label="New group name" htmlFor="employeeGroupName" className="max-w-xl">
              <input id="employeeGroupName" name="employeeGroupName" className={inputClass} placeholder="Group name" />
            </Field>
          ) : null}
        </FormSection>
        <FormSection title="">
          <Field
            label="Holiday group"
            htmlFor="holidayGroup"
            optional
            hint={
              <>
                The list of holiday groups can be updated in{" "}
                <Link href="/employer/payroll/settings?tab=holidays" className="text-[#0052cc] hover:underline dark:text-primary">
                  payroll settings
                </Link>
                .
              </>
            }
            className="max-w-xl"
          >
            <select id="holidayGroup" name="holidayGroup" className={selectClass} defaultValue={profile?.holidayGroup ?? ""}>
              <option value="">Select group</option>
              {HOLIDAY_GROUPS.filter((group) => group.id !== "all").map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-[14px] text-[#172b4d] dark:text-foreground">
            <input type="checkbox" name="includeHolidaysInPayslips" defaultChecked={profile?.includeHolidaysInPayslips === true} />
            Include holidays in payslips
          </label>
        </FormSection>
        <FormSection title="">
          <Field label="Ordinary earnings rate" htmlFor="ordinaryEarningsRate" className="max-w-xl">
            <select id="ordinaryEarningsRate" name="ordinaryEarningsRate" className={selectClass} defaultValue={profile?.ordinaryEarningsRate ?? "Ordinary hours"}>
              {earningsRates.map((rate) => (
                <option key={rate}>{rate}</option>
              ))}
            </select>
          </Field>
        </FormSection>
        <FormSection title="Superannuation memberships">
          <Field label="Super fund" htmlFor="superFundLabel" className="max-w-xl">
            <select id="superFundLabel" name="superFundLabel" className={selectClass} defaultValue={profile?.superFundLabel ?? ""}>
              <option value="">Select a super fund</option>
              {profile?.superFundLabel && !DEMO_SUPER_FUNDS.some((fund) => fund.name === profile.superFundLabel) ? (
                <option value={profile.superFundLabel}>{profile.superFundLabel}</option>
              ) : null}
              {DEMO_SUPER_FUNDS.map((fund) => (
                <option key={fund.usi} value={fund.name}>
                  {fund.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Membership number" htmlFor="superMembershipNumber" hint="Used with the primary bank account. Super on each wage is listed against this membership." className="max-w-xl">
            <input
              id="superMembershipNumber"
              name="superMembershipNumber"
              defaultValue={profile?.superMembershipNumber ?? ""}
              autoComplete="off"
              placeholder="Membership number"
              className={inputClass}
            />
          </Field>
        </FormSection>
        <FormSection title="Permissions">
          <p className="text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Employee permissions (optional)</p>
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" name="canApproveLeave" defaultChecked={profile?.canApproveLeave === true} />
            Can approve leave
          </label>
          <label className="flex items-center gap-2 text-[14px]">
            <input type="checkbox" name="canApproveTimesheets" defaultChecked={profile?.canApproveTimesheets === true} />
            Can approve timesheets
          </label>
          <div className="max-w-xl rounded-md border border-[#b3d4ff] bg-[#deebff] px-4 py-3 text-[13px] leading-relaxed text-[#172b4d] dark:border-primary/40 dark:bg-primary-soft dark:text-foreground">
            <p className="font-semibold">Timesheet permissions</p>
            <p className="mt-1">
              These options record whether {firstName} can approve leave and timesheets. Organisation access is still set in{" "}
              <Link href="/employer/team" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                Access & permissions
              </Link>
              .
            </p>
          </div>
        </FormSection>
        <FormSection title="Default approvers">
          <p className="max-w-xl text-[13px] leading-relaxed text-[#6b7785]">
            {`${firstName}'s approver is pre-selected when a timesheet is submitted. A different approver can still be chosen. If no default approver is set, one has to be selected at the time.`}
          </p>
          <Field label="Default timesheet approver" htmlFor="defaultTimesheetApproverId" optional className="max-w-xl">
            <select id="defaultTimesheetApproverId" name="defaultTimesheetApproverId" className={selectClass} defaultValue={profile?.defaultTimesheetApproverId ?? ""}>
              <option value="">Select default timesheet approver</option>
              {approvers.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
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

export function TaxesTabForm({
  employeeId,
  profile,
  startDate,
}: {
  employeeId: string;
  profile?: Profile;
  startDate: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<"tfn" | "exemption">(profile?.tfnExemptionReason ? "exemption" : "tfn");
  const [tfnInput, setTfnInput] = useState("");
  const [exemption, setExemption] = useState<TfnExemptionId | "">(profile?.tfnExemptionReason ?? "");
  const [residency, setResidency] = useState<TaxResidency>(profile?.residencyStatus ?? "australian");
  const [threshold, setThreshold] = useState(profile?.claimsTaxFreeThreshold === true);
  const [studyAnswer, setStudyAnswer] = useState<"yes" | "no">(profile?.studyLoans?.length ? "yes" : "no");
  const [studyLoans, setStudyLoans] = useState<StudyLoan[]>(profile?.studyLoans ?? []);
  const [medicare, setMedicare] = useState<MedicareLevy>(profile?.medicareLevy ?? "standard");
  const [visa, setVisa] = useState<"417" | "462" | "">(profile?.whmVisa ?? "");
  const [country, setCountry] = useState(profile?.whmCountry ?? "");
  const digits = tfnDigits(tfnInput);
  const tfnReady = isValidTfn(digits);
  const usingStoredTfn = mode === "tfn" && !digits && !!profile?.tfn;
  const preview = deriveTaxScale({
    residency,
    tfn: usingStoredTfn ? profile?.tfn : mode === "tfn" ? digits : "",
    exemption: mode === "exemption" ? exemption : "",
    claimsTaxFreeThreshold: residency === "australian" ? threshold : false,
    studyLoans: studyAnswer === "yes" ? studyLoans : [],
    medicareLevy: medicare,
    startDate,
    today: new Date().toISOString().slice(0, 10),
  });
  const graceLabel = preview.graceUntil
    ? new Date(`${preview.graceUntil}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })
    : "";

  function toggleLoan(id: StudyLoan) {
    setStudyLoans((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface"
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "tfn" && digits && !tfnReady) {
          toast.error("That TFN does not pass the Australian check.");
          return;
        }
        if (mode === "exemption" && !exemption) {
          toast.error("Choose why a TFN cannot be provided.");
          return;
        }
        if (mode === "tfn" && !digits && !profile?.tfn) {
          toast.error("Enter the TFN, or switch to the reason they cannot provide one.");
          return;
        }
        start(async () => {
          const res = await updateEmployeeRecord({
            employeeId,
            residencyStatus: residency,
            tfn: mode === "tfn" ? digits : "",
            keepExistingTfn: usingStoredTfn,
            tfnExemptionReason: mode === "exemption" ? exemption : "",
            claimsTaxFreeThreshold: residency === "australian" ? threshold : false,
            studyLoans: studyAnswer === "yes" ? studyLoans : [],
            medicareLevy: medicare,
            whmVisa: residency === "working_holiday" ? visa : "",
            whmCountry: residency === "working_holiday" ? country : "",
          });
          if (res.ok) {
            toast.success(mode === "tfn" ? "TFN and tax scale saved." : "TFN exemption and tax scale saved.");
            setTfnInput("");
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <div className="border-b border-[#dfe1e6] py-4 dark:border-border">
        <h2 className="text-[16px] font-semibold">Tax file number</h2>
        <p className="mt-1 max-w-2xl text-[13px] text-[#6b7785]">
          The answers below choose the tax scale. Pay runs name that scale. The dollar amount stays on the synthetic rate until a reviewed ATO tax table is connected.
        </p>
      </div>
      <div className="mt-4 grid max-w-xl grid-cols-2 rounded-md border border-[#dfe1e6] p-1 dark:border-border">
        <button type="button" className={`rounded px-3 py-2 text-[14px] font-medium ${mode === "tfn" ? "bg-[#0052cc] text-white" : "text-[#172b4d] dark:text-foreground"}`} onClick={() => setMode("tfn")}>
          Enter TFN
        </button>
        <button type="button" className={`rounded px-3 py-2 text-[14px] font-medium ${mode === "exemption" ? "bg-[#0052cc] text-white" : "text-[#172b4d] dark:text-foreground"}`} onClick={() => setMode("exemption")}>
          Cannot provide a TFN
        </button>
      </div>
      {mode === "tfn" ? (
        <FormSection title="">
          {profile?.tfn ? <p className="text-[13px] text-[#6b7785]">TFN on file {maskTfn(profile.tfn)}. Leave the box empty to keep it, or type a replacement.</p> : null}
          <Field label="Tax file number" htmlFor="tfn" hint={digits ? (tfnReady ? "TFN check passed." : digits.length >= 8 ? "This number does not pass the TFN check." : "Enter all 8 or 9 digits.") : "8 or 9 digits. Spaces are added as you type."} className="max-w-xs">
            <input
              id="tfn"
              inputMode="numeric"
              autoComplete="off"
              value={formatTfn(tfnInput)}
              placeholder={profile?.tfn ? maskTfn(profile.tfn) : "000 000 000"}
              className={inputClass}
              onChange={(e) => setTfnInput(tfnDigits(e.target.value))}
            />
          </Field>
        </FormSection>
      ) : (
        <FormSection title="Reason a TFN cannot be provided">
          <div className="grid max-w-3xl gap-3">
            {TFN_EXEMPTIONS.map((reason) => (
              <label key={reason.id} className={`block rounded-md border p-3 ${exemption === reason.id ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
                <span className="flex items-start gap-3">
                  <input type="radio" name="tfnExemptionReason" className="mt-1" checked={exemption === reason.id} onChange={() => setExemption(reason.id)} />
                  <span>
                    <span className="block text-[14px] font-semibold">{reason.label}</span>
                    <span className="mt-1 block text-[13px] text-[#6b7785]">{reason.detail}</span>
                    <span className="mt-1 block text-[12px] text-[#6b7785]">STP exemption code {reason.stpCode}</span>
                  </span>
                </span>
              </label>
            ))}
          </div>
        </FormSection>
      )}
      <FormSection title="Residency">
        <div className="grid max-w-3xl gap-3">
          {(
            [
              ["australian", "Australian resident", "Can claim the tax-free threshold from this employer."],
              ["foreign", "Foreign resident", "Tax-free threshold is not available."],
              ["working_holiday", "Working holiday maker", "Taxed from the first dollar on the working holiday scale."],
            ] as const
          ).map(([value, label, detail]) => (
            <label key={value} className={`block rounded-md border p-3 ${residency === value ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <span className="flex items-start gap-3">
                <input type="radio" name="residencyStatus" className="mt-1" checked={residency === value} onChange={() => setResidency(value)} />
                <span>
                  <span className="block text-[14px] font-semibold">{label}</span>
                  <span className="mt-0.5 block text-[13px] text-[#6b7785]">{detail}</span>
                </span>
              </span>
            </label>
          ))}
        </div>
        {residency === "working_holiday" ? (
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <Field label="Visa" htmlFor="whmVisa">
              <select id="whmVisa" className={selectClass} value={visa} onChange={(e) => setVisa(e.target.value as "417" | "462" | "")}>
                <option value="">Select a visa</option>
                <option value="417">417 Working Holiday</option>
                <option value="462">462 Work and Holiday</option>
              </select>
            </Field>
            <Field label="Home country" htmlFor="whmCountry">
              <input id="whmCountry" className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Country" />
            </Field>
          </div>
        ) : null}
      </FormSection>
      <FormSection title="Tax-free threshold">
        {residency === "australian" ? (
          <div className="flex max-w-xl gap-3">
            <label className={`flex-1 rounded-md border p-3 text-[14px] ${threshold ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <input type="radio" className="mr-2" checked={threshold} onChange={() => setThreshold(true)} />
              Claims it here
            </label>
            <label className={`flex-1 rounded-md border p-3 text-[14px] ${!threshold ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <input type="radio" className="mr-2" checked={!threshold} onChange={() => setThreshold(false)} />
              Does not claim it
            </label>
          </div>
        ) : (
          <p className="max-w-xl text-[13px] text-[#6b7785]">This residency cannot claim the tax-free threshold from this employer.</p>
        )}
        <p className="max-w-xl text-[13px] text-[#6b7785]">Only one employer should have the tax-free threshold. A second job should leave it off.</p>
      </FormSection>
      <FormSection title="Study and training support loans">
        <div className="flex max-w-xl gap-3">
          <label className={`flex-1 rounded-md border p-3 text-[14px] ${studyAnswer === "yes" ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
            <input type="radio" className="mr-2" checked={studyAnswer === "yes"} onChange={() => setStudyAnswer("yes")} />
            Has a loan
          </label>
          <label className={`flex-1 rounded-md border p-3 text-[14px] ${studyAnswer === "no" ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
            <input type="radio" className="mr-2" checked={studyAnswer === "no"} onChange={() => setStudyAnswer("no")} />
            No loan
          </label>
        </div>
        {studyAnswer === "yes" ? (
          <div className="flex max-w-3xl flex-wrap gap-2">
            {STUDY_LOANS.map((loan) => (
              <label key={loan.id} className={`rounded-md border px-3 py-2 text-[13px] ${studyLoans.includes(loan.id) ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
                <input type="checkbox" className="mr-2" checked={studyLoans.includes(loan.id)} onChange={() => toggleLoan(loan.id)} />
                {loan.label}
              </label>
            ))}
          </div>
        ) : null}
      </FormSection>
      <FormSection title="Medicare levy">
        <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
          {(
            [
              ["standard", "Standard", "Full Medicare levy."],
              ["half", "Half exemption", "Levy is reduced by half."],
              ["full", "Full exemption", "No Medicare levy."],
            ] as const
          ).map(([value, label, detail]) => (
            <label key={value} className={`rounded-md border p-3 ${medicare === value ? "border-[#4c9aff] bg-[#f3f8ff]" : "border-[#dfe1e6] dark:border-border"}`}>
              <input type="radio" className="mr-2" checked={medicare === value} onChange={() => setMedicare(value)} />
              <span className="text-[14px] font-semibold">{label}</span>
              <span className="mt-1 block text-[12px] text-[#6b7785]">{detail}</span>
            </label>
          ))}
        </div>
      </FormSection>
      <div className="mb-2 max-w-3xl rounded-md border border-[#b3d4ff] bg-[#deebff] px-4 py-3 text-[13px] leading-relaxed text-[#172b4d] dark:border-primary/40 dark:bg-primary-soft dark:text-foreground">
        <p className="font-semibold">What the next pay will use</p>
        <p className="mt-1">{preview.label}. {preview.summary}</p>
        {preview.stpCode ? <p className="mt-1">A live STP file would send exemption code {preview.stpCode}, not a personal TFN.</p> : null}
        {graceLabel ? <p className="mt-1">{preview.graceExpired ? `Grace ended ${graceLabel}.` : `Application grace runs until ${graceLabel}.`}</p> : null}
        <p className="mt-1">The payslip will name this scale. The withholding dollars stay synthetic until a reviewed ATO tax table is connected.</p>
      </div>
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
      <div className="mt-4 rounded-md border border-[#dfe1e6] bg-[#f4f5f7] px-3 py-3 text-[13px] leading-relaxed text-[#42526e] dark:border-border dark:bg-surface-subtle">
        <p className="font-medium text-[#172b4d] dark:text-foreground">Super paid with wages</p>
        <p className="mt-1">
          {profile?.superFundLabel && profile.superMembershipNumber
            ? `${profile.superFundLabel} · membership ${profile.superMembershipNumber}. Each wage includes the super contribution for this membership, using this bank account as the payment account.`
            : "Choose a super fund and membership number on Employment. Super is then included with each wage and tied to this bank account."}
        </p>
      </div>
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
  const [superLine, setSuperLine] = useState(superFundLabel ?? "");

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
            <select className={selectClass} value={superLine} onChange={(e) => setSuperLine(e.target.value)}>
              <option value="">Select a super fund</option>
              {superLine && !DEMO_SUPER_FUNDS.some((fund) => fund.name === superLine) ? <option value={superLine}>{superLine}</option> : null}
              {DEMO_SUPER_FUNDS.map((fund) => (
                <option key={fund.usi} value={fund.name}>
                  {fund.name}
                </option>
              ))}
            </select>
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
  hours?: number;
};

export function LeaveTabPanel({
  employeeId,
  employeeName,
  leave,
  canApprove,
  balances,
  ordinaryHoursPerWeek,
}: {
  employeeId: string;
  employeeName: string;
  leave: LeaveRow[];
  canApprove: boolean;
  balances: {
    annualAssigned: number;
    personalAssigned: number;
    annualHeld: number;
    personalHeld: number;
    annualRemaining: number;
    personalRemaining: number;
  };
  ordinaryHoursPerWeek?: number;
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
          <h2 className="text-[16px] font-semibold">Leave balances</h2>
          <AssignLeaveBalanceButton employeeId={employeeId} annualHours={balances.annualAssigned} personalHours={balances.personalAssigned} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-[13px] text-[#6b7785]">Annual leave remaining</p>
            <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">{formatLeaveHours(balances.annualRemaining)} hours</p>
            {balances.annualHeld > 0 ? <p className="text-[12px] text-[#6b7785]">{formatLeaveHours(balances.annualHeld)} hours already requested or approved</p> : null}
          </div>
          <div>
            <p className="text-[13px] text-[#6b7785]">Personal leave remaining</p>
            <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">{formatLeaveHours(balances.personalRemaining)} hours</p>
            <p className="text-[12px] text-[#6b7785]">Sick and carer&apos;s leave share this balance.{balances.personalHeld > 0 ? ` ${formatLeaveHours(balances.personalHeld)} hours already requested or approved.` : ""}</p>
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
          <LeaveNewRequestButton
            employees={[{ id: employeeId, name: employeeName, ...balances, ordinaryHoursPerWeek }]}
            variant="outline"
          />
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
              <LeaveNewRequestButton employees={[{ id: employeeId, name: employeeName, ...balances, ordinaryHoursPerWeek }]} />
            </div>
          </div>
        ) : (
          <ul className="divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
            {rows.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <span>
                  {l.kind}
                  {l.hours ? ` · ${formatLeaveHours(l.hours)} hours` : ""} · {safeDateLabel(l.startsAt)} – {safeDateLabel(l.endsAt)}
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
