"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { respondToEmploymentVerification } from "@/server/actions/employment-verification";
import type { VerifierAuthority } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function VerifyEmploymentForm({ token, title, startDate, endDate }: { token: string; title: string; startDate: string; endDate?: string }) {
  const [name, setName] = useState("");
  const [authority, setAuthority] = useState<VerifierAuthority>("manager");
  const [authorised, setAuthorised] = useState(false);
  const [workedThere, setWorkedThere] = useState(true);
  const [dispute, setDispute] = useState(false);
  const [jobTitle, setJobTitle] = useState(title);
  const [start, setStart] = useState(startDate.slice(0, 10));
  const [end, setEnd] = useState(endDate?.slice(0, 10) ?? "");
  const [employmentType, setEmploymentType] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const send = () =>
    startTransition(async () => {
      const res = await respondToEmploymentVerification(token, { name, authority, authorised, workedThere, dispute, title: jobTitle, startDate: start, endDate: end, employmentType });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setDone(dispute || !workedThere || !authorised ? "closed" : "recorded");
    });

  if (done === "recorded") return <p className="text-sm">Recorded. Only the fields you confirmed are marked confirmed. You do not need a Matchbase account.</p>;
  if (done === "closed") return <p className="text-sm">Recorded. This role was not marked employer verified.</p>;

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Field label="Your name" htmlFor="verifier-name" required>
        <Input id="verifier-name" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Your authority" htmlFor="verifier-authority" required hint="A Gmail or Outlook address is acceptable. Authority comes from your role, not the email domain.">
        <select id="verifier-authority" className="h-10 w-full rounded-md border border-border bg-surface px-3 text-sm" value={authority} onChange={(event) => setAuthority(event.target.value as VerifierAuthority)}>
          <option value="owner">Business owner</option>
          <option value="hr">HR or payroll</option>
          <option value="manager">Manager who supervised this work</option>
        </select>
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={authorised} onChange={(event) => setAuthorised(event.target.checked)} />
        I am authorised to confirm employment at this business. Opening this link is not enough on its own.
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={workedThere} onChange={(event) => setWorkedThere(event.target.checked)} />
        This person worked here in this period.
      </label>
      <Field label="Job title you can confirm" htmlFor="verifier-title">
        <Input id="verifier-title" value={jobTitle} maxLength={120} onChange={(event) => setJobTitle(event.target.value)} />
      </Field>
      <Field label="Start date you can confirm" htmlFor="verifier-start">
        <Input id="verifier-start" type="date" value={start} onChange={(event) => setStart(event.target.value)} />
      </Field>
      <Field label="Employment type" htmlFor="verifier-type" hint="Optional. For example, casual, part-time or full-time.">
        <Input id="verifier-type" value={employmentType} maxLength={40} onChange={(event) => setEmploymentType(event.target.value)} />
      </Field>
      <Field label="End date" htmlFor="verifier-end" hint="Leave blank if they still work here, or if you cannot confirm an end date.">
        <Input id="verifier-end" type="date" value={end} onChange={(event) => setEnd(event.target.value)} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={dispute} onChange={(event) => setDispute(event.target.checked)} />
        I dispute this record.
      </label>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Submit confirmation"}
      </Button>
    </form>
  );
}
