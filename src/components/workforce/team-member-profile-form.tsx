"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { updateTeamMemberCore } from "@/server/actions/workforce";
import { employerPayrollEmployeeHref, employerScheduleHref, employerTeamMessagesHref } from "@/lib/workforce/workplace-hrefs";
import { splitEmployeeName } from "@/lib/workforce/team-list";

const ROLE_SUGGESTIONS = ["Manager", "Assistant manager", "Supervisor", "Part-time supervisor", "Team leader", "Sales assistant", "Team member"];

export function TeamMemberProfileForm({
  employee,
  workplaces,
  canMessage,
  roleOptions,
}: {
  employee: {
    id: string;
    fullName: string;
    email: string;
    mobile?: string;
    roleTitle: string;
    workplaceIds: string[];
    employmentTypes: string[];
    maxWeeklyHours?: number;
    minWeeklyHours?: number;
    /** Present when the viewer may see pay. */
    pay?: { hourlyRateCents?: number; annualSalaryCents?: number; canEdit: boolean };
    teamAccess?: "user" | "admin";
    userId?: string;
  };
  workplaces: { id: string; label: string }[];
  canMessage: boolean;
  /** Roles already used in this workspace, offered as suggestions. */
  roleOptions?: string[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const names = splitEmployeeName(employee.fullName);
  const [firstName, setFirstName] = useState(names.firstName);
  const [lastName, setLastName] = useState(names.lastName);
  const [email, setEmail] = useState(employee.email);
  const [mobile, setMobile] = useState(employee.mobile ?? "");
  const [roleTitle, setRoleTitle] = useState(employee.roleTitle);
  const [employmentType, setEmploymentType] = useState(employee.employmentTypes[0] ?? "casual");
  const [maxWeeklyHours, setMaxWeeklyHours] = useState(employee.maxWeeklyHours != null ? String(employee.maxWeeklyHours) : "");
  const [minWeeklyHours, setMinWeeklyHours] = useState(
    employee.minWeeklyHours != null ? String(employee.minWeeklyHours) : (employee.employmentTypes[0] ?? "") === "full_time" ? "38" : "",
  );
  const hoursError =
    minWeeklyHours !== "" && maxWeeklyHours !== "" && Number(maxWeeklyHours) < Number(minWeeklyHours)
      ? "Maximum hours can't be less than minimum hours."
      : null;
  const [workplaceIds, setWorkplaceIds] = useState<string[]>(employee.workplaceIds);
  const pay = employee.pay;
  const [payType, setPayType] = useState<"hourly" | "salary">(pay?.annualSalaryCents ? "salary" : "hourly");
  const [hourly, setHourly] = useState(pay?.hourlyRateCents != null ? (pay.hourlyRateCents / 100).toFixed(2) : "");
  const [annual, setAnnual] = useState(pay?.annualSalaryCents != null ? String(Math.round(pay.annualSalaryCents / 100)) : "");
  const dollarsToCents = (v: string) => {
    const n = Number(v.replace(/[$,\s]/g, ""));
    return v.trim() === "" ? null : Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
  };
  const hourlyCents = dollarsToCents(hourly);
  const annualCents = dollarsToCents(annual);
  const payError =
    pay?.canEdit && payType === "hourly" && Number.isNaN(hourlyCents)
      ? "Enter the hourly rate in dollars, e.g. 28.50."
      : pay?.canEdit && payType === "salary" && (Number.isNaN(annualCents) || (annualCents != null && annualCents < 1_000_00))
        ? "Enter the yearly salary in dollars, e.g. 65000."
        : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="secondary">
          <Link href={employerPayrollEmployeeHref(employee.id)}>Open in Payroll</Link>
        </Button>
        <Button asChild size="sm" variant="secondary">
          <Link href={employerScheduleHref()}>View Schedule</Link>
        </Button>
        {canMessage ? (
          <Button asChild size="sm" variant="secondary">
            <Link href={employerTeamMessagesHref({ employeeId: employee.id })}>Message</Link>
          </Button>
        ) : null}
      </div>
      {employee.teamAccess === "admin" && !employee.userId ? (
        <p className="rounded-md border border-warning-fg/30 bg-warning-bg px-3 py-2 text-sm text-warning-fg">
          Admin badge is set, but this person has no login yet — Workplace Manager permissions apply once they have an organisation account.
        </p>
      ) : null}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const res = await updateTeamMemberCore({
              employeeId: employee.id,
              firstName,
              lastName,
              email,
              mobile,
              roleTitle,
              workplaceIds,
              employmentType: employmentType as "full_time" | "part_time" | "casual",
              maxWeeklyHours: maxWeeklyHours === "" ? null : Number(maxWeeklyHours),
              minWeeklyHours: minWeeklyHours === "" ? null : Number(minWeeklyHours),
              ...(pay?.canEdit
                ? payType === "salary"
                  ? { annualSalaryCents: annualCents ?? null }
                  : { hourlyRateCents: hourlyCents ?? null, annualSalaryCents: null }
                : {}),
            });
            if (res.ok) {
              toast.success("Profile saved");
              router.refresh();
            } else toast.error(res.error);
          });
        }}
      >
        <Field label="First name" htmlFor="tm-first">
          <Input id="tm-first" value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
        </Field>
        <Field label="Last name" htmlFor="tm-last">
          <Input id="tm-last" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </Field>
        <Field label="Email" htmlFor="tm-email">
          <Input id="tm-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Mobile" htmlFor="tm-mobile">
          <Input id="tm-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} />
        </Field>
        <Field label="Role" htmlFor="tm-role" hint="Used to filter the roster, e.g. Manager or Part-time supervisor.">
          <Input id="tm-role" list="tm-role-options" value={roleTitle} placeholder="e.g. Manager" onChange={(e) => setRoleTitle(e.target.value)} />
          <datalist id="tm-role-options">
            {[...new Set([...(roleOptions ?? []), ...ROLE_SUGGESTIONS])].map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
        </Field>
        <Field label="Worker type" htmlFor="tm-type">
          <Select
            id="tm-type"
            value={employmentType}
            onChange={(e) => {
              const next = e.target.value;
              setEmploymentType(next);
              if (next === "full_time" && minWeeklyHours === "") setMinWeeklyHours("38");
            }}
          >
            <option value="full_time">Full time</option>
            <option value="part_time">Part time</option>
            <option value="casual">Casual</option>
          </Select>
        </Field>
        <Field
          label="Minimum hours / week"
          htmlFor="tm-min-hours"
          hint={
            employmentType === "full_time"
              ? "Full time is usually 38. The auto-roster gives this person at least these hours when the roster needs them."
              : "From their contract. Leave blank if there is no minimum. They can still be rostered more, up to the maximum."
          }
        >
          <Input id="tm-min-hours" type="number" min={0} max={80} step={0.5} value={minWeeklyHours} onChange={(e) => setMinWeeklyHours(e.target.value)} />
        </Field>
        <Field label="Maximum hours / week" htmlFor="tm-hours" hint="Leave blank for no limit. The auto-roster never goes over this." error={hoursError ?? undefined}>
          <Input id="tm-hours" type="number" min={0} max={80} step={0.5} value={maxWeeklyHours} onChange={(e) => setMaxWeeklyHours(e.target.value)} />
        </Field>
        {pay ? (
          <fieldset className="space-y-2 rounded-xl border border-border p-3">
            <legend className="px-1 text-[13px] font-medium">Pay</legend>
            <div role="radiogroup" aria-label="How they're paid" className="flex gap-1 rounded-lg bg-neutral-bg p-1">
              {(["hourly", "salary"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={payType === k}
                  disabled={!pay.canEdit}
                  onClick={() => setPayType(k)}
                  className={`flex-1 rounded-md px-2 py-1.5 text-[13px] font-medium ${payType === k ? "bg-surface shadow-xs" : "text-muted-foreground"}`}
                >
                  {k === "hourly" ? "Hourly rate" : "Annual salary"}
                </button>
              ))}
            </div>
            {payType === "hourly" ? (
              <Field
                label="Base hourly rate ($)"
                htmlFor="tm-rate"
                hint="Before casual loading. Saturday, Sunday, after-6pm, public holiday and overtime rates are added from the award."
                error={payError ?? undefined}
              >
                <Input id="tm-rate" inputMode="decimal" placeholder="e.g. 28.50" value={hourly} onChange={(e) => setHourly(e.target.value)} readOnly={!pay.canEdit} />
              </Field>
            ) : (
              <Field
                label="Annual salary ($)"
                htmlFor="tm-salary"
                hint={
                  annualCents && !Number.isNaN(annualCents)
                    ? `About $${Math.round(annualCents / 52 / 100).toLocaleString("en-AU")} a week before tax, plus super. Paid the same each week; no hourly rates.`
                    : "Paid the same each week (salary ÷ 52), plus super. Usually for full-time staff."
                }
                error={payError ?? undefined}
              >
                <Input id="tm-salary" inputMode="decimal" placeholder="e.g. 65000" value={annual} onChange={(e) => setAnnual(e.target.value)} readOnly={!pay.canEdit} />
              </Field>
            )}
            {!pay.canEdit ? <p className="text-xs text-muted-foreground">You can see pay but not change it.</p> : null}
          </fieldset>
        ) : null}
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Workplaces</legend>
          <ul className="space-y-1.5">
            {workplaces.map((w) => {
              const checked = workplaceIds.includes(w.id);
              return (
                <li key={w.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => setWorkplaceIds((prev) => (checked ? prev.filter((id) => id !== w.id) : [...prev, w.id]))}
                    />
                    {w.label}
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>

        <Button type="submit" size="sm" disabled={pending || Boolean(hoursError) || Boolean(payError)}>
          {pending ? "Saving…" : "Save details"}
        </Button>
      </form>
    </div>
  );
}
