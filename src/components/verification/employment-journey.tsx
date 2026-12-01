"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { JourneyFrame } from "@/components/verification/journey-frame";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { VERIFICATION_LABEL, VERIFICATION_TONE, verificationStatus } from "@/lib/profile/passport";
import type { ExperienceEntry, VerifierAuthority } from "@/lib/domain/types";
import {
  disputeEmploymentVerification,
  requestEmploymentVerification,
  resendEmploymentVerification,
  updateEmploymentForVerification,
  uploadExperienceEvidence,
  withdrawEmploymentVerification,
} from "@/server/actions/employment-verification";

const STEPS = ["Review", "Verifier", "Send", "Waiting", "Result"] as const;
const WAIT_MS = 3 * 86_400_000;

export function EmploymentJourney({ entry, candidateName }: { entry: ExperienceEntry; candidateName: string }) {
  const router = useRouter();
  const status = verificationStatus(entry);
  const [pending, start] = useTransition();
  const [step, setStep] = useState(() => initialStep(entry));
  const [error, setError] = useState<string | null>(null);
  const [employer, setEmployer] = useState(entry.employer);
  const [title, setTitle] = useState(entry.title);
  const [startDate, setStartDate] = useState(entry.startDate.slice(0, 10));
  const [endDate, setEndDate] = useState(entry.endDate?.slice(0, 10) ?? "");
  const [contactName, setContactName] = useState(entry.verification?.contactName ?? "");
  const [contactRole, setContactRole] = useState(entry.verification?.contactRole ?? "");
  const [email, setEmail] = useState(entry.verification?.contactEmail ?? "");
  const [authority, setAuthority] = useState<VerifierAuthority>(entry.verification?.nominatedAuthority ?? "manager");
  const [consent, setConsent] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [emailNote, setEmailNote] = useState<string | null>(null);
  const [dispute, setDispute] = useState("");

  const frame = {
    eyebrow: "Employment",
    title: entry.title,
    description: "Ask someone who can speak for this business to confirm this role. Each job is confirmed on its own.",
    step,
    stepCount: STEPS.length,
    stepLabel: STEPS[step] ?? "Result",
    error,
    pending,
  };

  const saveDetails = () => {
    setError(null);
    start(async () => {
      const res = await updateEmploymentForVerification(entry.id, { employer, title, startDate, endDate });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (res.data?.reverify) toast.message("The previous confirmation was cleared. Send a new request.");
      setStep(1);
      router.refresh();
    });
  };

  const send = () => {
    setError(null);
    if (!consent) {
      setError("Confirm you agree to Matchbase contacting this person about this role.");
      return;
    }
    start(async () => {
      const res = await requestEmploymentVerification(entry.id, { email, contactName, contactRole, authority, consent });
      if (!res.ok || !res.data) {
        setError(res.ok ? "The link could not be created." : res.error);
        return;
      }
      setLink(res.data.link);
      setEmailNote(res.data.reason);
      setStep(3);
      toast.success("Verification request created");
      router.refresh();
    });
  };

  const remind = () => {
    start(async () => {
      const res = await resendEmploymentVerification(entry.id);
      if (!res.ok || !res.data) {
        setError(res.ok ? "The link could not be created." : res.error);
        return;
      }
      setLink(res.data.link);
      setEmailNote(res.data.reason);
      toast.success("A new link is ready");
      router.refresh();
    });
  };

  const withdraw = () => {
    start(async () => {
      const res = await withdrawEmploymentVerification(entry.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Request cancelled");
      router.refresh();
      setStep(0);
    });
  };

  const evidence = (file: File | undefined) => {
    if (!file) return;
    const body = new FormData();
    body.set("experienceId", entry.id);
    body.set("file", file);
    start(async () => {
      const res = await uploadExperienceEvidence(body);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Evidence saved for review. It is not marked employer verified.");
      router.refresh();
    });
  };

  const sendDispute = () => {
    start(async () => {
      const res = await disputeEmploymentVerification(entry.id, dispute);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Dispute recorded. This role is no longer shown as confirmed.");
      router.refresh();
    });
  };

  if (step === 0) {
    return (
      <JourneyFrame {...frame} onContinue={saveDetails} help={<p>Changing an employer, title or date on a confirmed role clears that confirmation. The role then has to be checked again.</p>}>
        <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
        <Field label="Employer" htmlFor="role-employer" required>
          <Input id="role-employer" value={employer} maxLength={120} onChange={(event) => setEmployer(event.target.value)} />
        </Field>
        <Field label="Job title" htmlFor="role-title" required>
          <Input id="role-title" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="Start date" htmlFor="role-start" required>
          <Input id="role-start" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
        </Field>
        <Field label="End date" htmlFor="role-end" hint="Leave blank if you still work here.">
          <Input id="role-end" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
        </Field>
      </JourneyFrame>
    );
  }

  if (step === 1) {
    return (
      <JourneyFrame
        {...frame}
        onBack={() => setStep(0)}
        onContinue={() => (email.includes("@") && contactName.trim().length > 1 ? setStep(2) : setError("Enter the verifier’s name and email."))}
        help={
          <p>
            A business owner, someone in HR or payroll, or the manager who supervised the work can confirm it. A small business can use a personal email. The email domain is not what proves authority.
          </p>
        }
      >
        <Field label="Business" htmlFor="verifier-business">
          <Input id="verifier-business" value={employer} readOnly />
        </Field>
        <Field label="Verifier’s name" htmlFor="verifier-name" required>
          <Input id="verifier-name" value={contactName} maxLength={80} onChange={(event) => setContactName(event.target.value)} />
        </Field>
        <Field label="Their position" htmlFor="verifier-role" hint="For example, owner or store manager.">
          <Input id="verifier-role" value={contactRole} maxLength={80} onChange={(event) => setContactRole(event.target.value)} />
        </Field>
        <Field label="Business email" htmlFor="verifier-email" required>
          <Input id="verifier-email" type="email" value={email} maxLength={120} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label="Who they are" htmlFor="verifier-authority">
          <Select id="verifier-authority" value={authority} onChange={(event) => setAuthority(event.target.value as VerifierAuthority)}>
            <option value="owner">Business owner</option>
            <option value="hr">HR or payroll</option>
            <option value="manager">Manager who supervised this work</option>
          </Select>
        </Field>
      </JourneyFrame>
    );
  }

  if (step === 2) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(1)} continueLabel="Send request" continueDisabled={!consent} onContinue={send}>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="text-muted-foreground">Candidate</dt>
            <dd>{candidateName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Employer</dt>
            <dd>{employer}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Role</dt>
            <dd>
              {title} · {startDate}
              {endDate ? ` – ${endDate}` : " – present"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Verifier</dt>
            <dd>
              {contactName}
              {contactRole ? `, ${contactRole}` : ""} · {email}
            </dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">They will be asked to confirm whether you worked there, the title, the dates, and the employment type if they know it. They will not see the rest of your profile.</p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          I agree to Matchbase contacting this person to confirm this role only.
        </label>
      </JourneyFrame>
    );
  }

  if (step === 3) {
    const requestedAt = entry.verification?.requestedAt ? Date.parse(entry.verification.requestedAt) : 0;
    const evidenceReady = status === "expired" || status === "unable_to_verify" || (entry.verification?.reminderCount ?? 0) > 0 || (requestedAt > 0 && Date.now() - requestedAt > WAIT_MS);
    return (
      <JourneyFrame {...frame} onBack={() => setStep(2)} onContinue={() => setStep(4)} continueLabel="View result" onCancel={status === "requested" || status === "pending" ? withdraw : undefined}>
        <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
        <p className="text-sm">Matchbase is waiting for the employer, unless you already uploaded a file. A file is not an employer confirmation.</p>
        {link ? (
          <div className="space-y-1">
            <Input readOnly aria-label="Verification link" value={link.startsWith("http") ? link : `${window.location.origin}${link}`} onFocus={(event) => event.currentTarget.select()} />
            <p className="text-xs text-muted-foreground">{emailNote}</p>
          </div>
        ) : null}
        {status === "requested" ? (
          <button type="button" className="text-sm text-primary hover:underline" disabled={pending} onClick={remind}>
            Send a reminder
          </button>
        ) : null}
        {evidenceReady ? (
          <label className="block text-sm text-muted-foreground">
            The employer has not confirmed this yet. You can upload a letter, contract, separation certificate or payslip. It stays private and waits for review.
            <Input
              className="mt-2"
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              disabled={pending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                evidence(file);
              }}
            />
          </label>
        ) : (
          <p className="text-sm text-muted-foreground">A supporting document can be added if the employer does not respond. Uploading it will not mark the role employer verified.</p>
        )}
      </JourneyFrame>
    );
  }

  const confirmed = entry.verification?.confirmed;
  return (
    <JourneyFrame {...frame} onBack={() => setStep(3)}>
      <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
      {confirmed ? (
        <p className="text-sm">
          Confirmed: {confirmed.workedThere ? "worked there" : "could not confirm the employment"}
          {confirmed.title ? `, title “${confirmed.title}”` : ""}
          {confirmed.startDate ? `, from ${confirmed.startDate}` : ""}
          {confirmed.endDate ? ` to ${confirmed.endDate}` : ""}
          {confirmed.employmentType ? `, ${confirmed.employmentType}` : ""}. Your original wording stays on the profile.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">There is no employer confirmation on this role yet.</p>
      )}
      {status === "verified" || status === "partial" || status === "documents_reviewed" || status === "unable_to_verify" ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            sendDispute();
          }}
        >
          <Field label="Dispute this result" htmlFor="dispute-note" hint="A disputed role is not shown as confirmed.">
            <Input id="dispute-note" value={dispute} maxLength={500} onChange={(event) => setDispute(event.target.value)} />
          </Field>
          <button type="submit" className="text-sm text-primary hover:underline" disabled={pending}>
            Submit dispute
          </button>
        </form>
      ) : null}
    </JourneyFrame>
  );
}

function initialStep(entry: ExperienceEntry) {
  const status = verificationStatus(entry);
  if (status === "verified" || status === "partial" || status === "disputed" || status === "documents_reviewed" || status === "unable_to_verify") return 4;
  if (status === "requested" || status === "pending" || status === "expired") return 3;
  return 0;
}
