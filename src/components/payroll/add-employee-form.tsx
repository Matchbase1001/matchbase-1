"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createManualEmployee } from "@/server/actions/workforce";
import { Field, FormSection, inputClass, selectClass } from "@/components/payroll/employee-form-styles";
import { DateField } from "@/components/ui/date-field";
import { AddressAutocomplete } from "@/components/payroll/address-autocomplete";

export function AddEmployeeForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [invite, setInvite] = useState(true);

  return (
    <form
      className="mx-auto max-w-2xl"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await createManualEmployee({
            title: String(fd.get("title") || "") || undefined,
            firstName: String(fd.get("firstName") || ""),
            middleName: String(fd.get("middleName") || "") || undefined,
            lastName: String(fd.get("lastName") || ""),
            dateOfBirth: String(fd.get("dateOfBirth") || "") || undefined,
            jobTitle: String(fd.get("jobTitle") || "") || undefined,
            gender: String(fd.get("gender") || "") || undefined,
            address: String(fd.get("address") || "") || undefined,
            mobile: String(fd.get("mobile") || "") || undefined,
            phone: String(fd.get("phone") || "") || undefined,
            email: String(fd.get("email") || ""),
            inviteToSelfService: invite,
            emergencyName: String(fd.get("emergencyName") || "") || undefined,
            emergencyRelationship: String(fd.get("emergencyRelationship") || "") || undefined,
            emergencyPhone: String(fd.get("emergencyPhone") || "") || undefined,
            emergencyEmail: String(fd.get("emergencyEmail") || "") || undefined,
          });
          if (res.ok && res.data) {
            toast.success("Employee saved.");
            router.push(`/employer/payroll/employees/${res.data.employeeId}?tab=details`);
            router.refresh();
          } else toast.error(res.ok ? "Missing employee id" : res.error);
        });
      }}
    >
      <div className="rounded-lg border border-[#dfe1e6] bg-white px-6 dark:border-border dark:bg-surface">
        <h1 className="border-b border-[#dfe1e6] py-4 text-[18px] font-semibold text-[#172b4d] dark:border-border dark:text-foreground">
          Personal details
        </h1>

        <FormSection title="Basic information">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" htmlFor="title" optional>
              <select id="title" name="title" className={selectClass} defaultValue="">
                <option value="">Select</option>
                <option>Mr</option>
                <option>Mrs</option>
                <option>Ms</option>
                <option>Miss</option>
                <option>Dr</option>
              </select>
            </Field>
            <Field label="First name" htmlFor="firstName">
              <input id="firstName" name="firstName" required className={inputClass} />
            </Field>
            <Field label="Middle name" htmlFor="middleName" optional>
              <input id="middleName" name="middleName" className={inputClass} />
            </Field>
            <Field label="Last name" htmlFor="lastName">
              <input id="lastName" name="lastName" required className={inputClass} />
            </Field>
          </div>
          <Field label="Date of birth" htmlFor="dateOfBirth" optional>
            <DateField id="dateOfBirth" name="dateOfBirth" className={inputClass} />
          </Field>
          <Field label="Job title" htmlFor="jobTitle" optional>
            <input id="jobTitle" name="jobTitle" className={inputClass} />
          </Field>
          <Field label="Gender" htmlFor="gender" optional>
            <select id="gender" name="gender" className={selectClass} defaultValue="">
              <option value="">Select gender</option>
              <option>Female</option>
              <option>Male</option>
              <option>Non-binary</option>
              <option>Prefer not to say</option>
            </select>
          </Field>
        </FormSection>

        <FormSection title="Contact information">
          <Field label="Address search" htmlFor="address" optional>
            <AddressAutocomplete id="address" name="address" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mobile number" htmlFor="mobile" optional>
              <input id="mobile" name="mobile" className={inputClass} />
            </Field>
            <Field label="Phone number" htmlFor="phone" optional>
              <input id="phone" name="phone" className={inputClass} />
            </Field>
          </div>
          <Field label="Email" htmlFor="email">
            <input id="email" name="email" type="email" required className={inputClass} />
          </Field>
          <label className="flex items-start gap-2 text-[14px] text-[#172b4d] dark:text-foreground">
            <input type="checkbox" className="mt-1" checked={invite} onChange={(e) => setInvite(e.target.checked)} />
            <span>Invite employee to Matchbase Me</span>
          </label>
          {invite ? (
            <div className="rounded-md bg-[#f4f5f7] px-3 py-2 text-[13px] text-[#42526e] dark:bg-neutral-bg dark:text-muted-foreground">
              Employees can use Matchbase Me to view payslips, submit timesheets and leave requests once their account is linked.
            </div>
          ) : null}
        </FormSection>

        <FormSection title="Emergency contact">
          <Field label="Name" htmlFor="emergencyName" optional>
            <input id="emergencyName" name="emergencyName" className={inputClass} />
          </Field>
          <Field label="Relationship" htmlFor="emergencyRelationship" optional>
            <input id="emergencyRelationship" name="emergencyRelationship" className={inputClass} />
          </Field>
          <Field label="Phone number" htmlFor="emergencyPhone" optional>
            <input id="emergencyPhone" name="emergencyPhone" className={inputClass} />
          </Field>
          <Field label="Email" htmlFor="emergencyEmail" optional>
            <input id="emergencyEmail" name="emergencyEmail" type="email" className={inputClass} />
          </Field>
        </FormSection>
      </div>

      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => router.push("/employer/payroll/employees")}
          className="h-10 rounded-md border border-[#0052cc] bg-white px-4 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={pending}
          className="h-10 rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-60 dark:bg-primary"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
