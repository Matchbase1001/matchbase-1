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

export function TeamMemberProfileForm({
  employee,
  workplaces,
  canMessage,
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
    teamAccess?: "user" | "admin";
    userId?: string;
  };
  workplaces: { id: string; label: string }[];
  canMessage: boolean;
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
        <Field label="Title" htmlFor="tm-role">
          <Input id="tm-role" value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} />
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

        <Button type="submit" size="sm" disabled={pending || Boolean(hoursError)}>
          {pending ? "Saving…" : "Save details"}
        </Button>
      </form>
    </div>
  );
}
