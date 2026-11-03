"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { WhatChangesPanel } from "@/components/workforce/what-changes-panel";
import type { WhatChangesPreview } from "@/lib/workforce/what-changes";
import { previewTeamMemberTermChanges, updateTeamMemberCore } from "@/server/actions/workforce";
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
  const [workplaceIds, setWorkplaceIds] = useState<string[]>(employee.workplaceIds);
  const [whatChanges, setWhatChanges] = useState<WhatChangesPreview | null>(null);
  const [diverged, setDiverged] = useState<string[] | undefined>(undefined);

  const termsDirty =
    roleTitle !== employee.roleTitle ||
    employmentType !== (employee.employmentTypes[0] ?? "casual") ||
    JSON.stringify([...workplaceIds].sort()) !== JSON.stringify([...employee.workplaceIds].sort());

  function clearTermPreview() {
    setWhatChanges(null);
    setDiverged(undefined);
  }

  function runTermPreview() {
    start(async () => {
      const res = await previewTeamMemberTermChanges({
        employeeId: employee.id,
        roleTitle,
        workplaceIds,
        employmentType: employmentType as "full_time" | "part_time" | "casual",
        plannedFingerprint: whatChanges?.plannedFingerprint,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setWhatChanges(res.data!.whatChanges);
      setDiverged(res.data!.whatChangesStillValid === false ? res.data!.whatChangesDiverged : undefined);
    });
  }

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
            let termFingerprint: string | undefined;
            if (termsDirty) {
              if (!whatChanges) {
                toast.error("Preview What changes? before saving employment terms.");
                return;
              }
              const check = await previewTeamMemberTermChanges({
                employeeId: employee.id,
                roleTitle,
                workplaceIds,
                employmentType: employmentType as "full_time" | "part_time" | "casual",
                plannedFingerprint: whatChanges.plannedFingerprint,
              });
              if (!check.ok) {
                toast.error(check.error);
                return;
              }
              setWhatChanges(check.data!.whatChanges);
              if (check.data!.whatChangesStillValid === false) {
                setDiverged(check.data!.whatChangesDiverged);
                toast.error("What changes? drifted — review the updated preview, then save again.");
                return;
              }
              termFingerprint = check.data!.whatChanges.plannedFingerprint;
            }
            const res = await updateTeamMemberCore({
              employeeId: employee.id,
              firstName,
              lastName,
              email,
              mobile,
              roleTitle,
              workplaceIds,
              employmentType: employmentType as "full_time" | "part_time" | "casual",
              maxWeeklyHours: maxWeeklyHours === "" ? undefined : Number(maxWeeklyHours),
              plannedFingerprint: termFingerprint,
            });
            if (res.ok) {
              toast.success("Profile saved");
              clearTermPreview();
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
          <Input
            id="tm-role"
            value={roleTitle}
            onChange={(e) => {
              setRoleTitle(e.target.value);
              clearTermPreview();
            }}
          />
        </Field>
        <Field label="Worker type" htmlFor="tm-type">
          <Select
            id="tm-type"
            value={employmentType}
            onChange={(e) => {
              setEmploymentType(e.target.value);
              clearTermPreview();
            }}
          >
            <option value="full_time">Full time</option>
            <option value="part_time">Part time</option>
            <option value="casual">Casual</option>
          </Select>
        </Field>
        <Field label="Standard hours / week" htmlFor="tm-hours">
          <Input id="tm-hours" type="number" min={0} max={80} value={maxWeeklyHours} onChange={(e) => setMaxWeeklyHours(e.target.value)} />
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
                      onChange={() => {
                        setWorkplaceIds((prev) => (checked ? prev.filter((id) => id !== w.id) : [...prev, w.id]));
                        clearTermPreview();
                      }}
                    />
                    {w.label}
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>

        {termsDirty ? (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              Role, worker type, or workplaces changed — preview What changes? (people, pay drafts, access, notifications) before saving.
            </p>
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={runTermPreview}>
              Preview What changes?
            </Button>
            {whatChanges ? <WhatChangesPanel preview={whatChanges} diverged={diverged} /> : null}
          </div>
        ) : null}

        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </Button>
      </form>
    </div>
  );
}
