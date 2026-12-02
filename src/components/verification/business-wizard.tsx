"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveAuthority, savePersonDetails, startBusinessIdentity, submitBusinessVerification } from "@/server/actions/business-verification";
import { RELATIONSHIP_LABEL, relationshipOptions } from "@/lib/verification/business";
import type { BusinessVerificationApplication, EmployerRelationship } from "@/lib/domain/types";
import { formatAbn } from "@/lib/abn/format";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

const STEPS = ["You", "Identity", "Authority", "Review"] as const;

export function BusinessWizard({
  initial,
  business,
}: {
  initial: BusinessVerificationApplication | undefined;
  /** Business already confirmed when the employer account was created. */
  business: { legalName: string; abn: string; abnStatus?: string; entityType?: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState<2 | 3 | 4 | 5>(initial?.step && initial.step >= 2 ? initial.step : 2);
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState({
    legalName: initial?.person?.legalName ?? "",
    title: initial?.person?.title ?? "",
    workEmail: initial?.person?.workEmail ?? "",
    phone: initial?.person?.phone ?? "",
    relationship: (initial?.person?.relationship ?? "owner") as EmployerRelationship,
  });
  const [identityNote, setIdentityNote] = useState(initial?.identity?.note ?? "");
  const [evidence, setEvidence] = useState(initial?.authority?.evidenceNote ?? "");
  const [authorityNoteText, setAuthorityNoteText] = useState(initial?.authority?.note ?? "");
  const [done, setDone] = useState<"review" | "access" | null>(null);

  const entityType = initial?.business?.entityType ?? business.entityType;
  const options = relationshipOptions(entityType);

  function run(task: () => Promise<void>) {
    setError(null);
    start(async () => {
      try {
        await task();
      } catch (err) {
        setError(err instanceof Error ? err.message : "That step was not saved.");
      }
    });
  }

  if (done) {
    return (
      <section className="mx-auto max-w-xl">
        <h1 className="text-2xl font-semibold tracking-tight text-navy">Application received</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {done === "access"
            ? "This business is already verified on Matchbase. Your request was sent to its administrator. Matching the ABN does not give you that organisation."
            : "Matchbase has the application. It is pending review. An active ABN and a completed form are not an approval."}
        </p>
        <Button className="mt-6" onClick={() => router.push("/employer/verification")}>
          Back to Verify
        </Button>
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <ol className="flex gap-2" aria-label="Verification progress">
        {STEPS.map((label, index) => {
          const number = index + 2;
          const current = number === step;
          return (
            <li key={label} className="min-w-0 flex-1">
              <p className={cn("truncate text-xs font-medium", current ? "text-foreground" : "text-muted-foreground")}>
                {index + 1}. {label}
              </p>
              <span className={cn("mt-1 block h-1 rounded-full", number <= step ? "bg-primary" : "bg-neutral-bg")} />
            </li>
          );
        })}
      </ol>

      <div className="mt-8">
        {step === 2 ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-navy">Who are you representing this business as?</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {business.legalName}
              {business.abn ? <> · ABN {formatAbn(business.abn)}</> : null} was confirmed when this account was created. Tell us your position so we can establish your authority to represent it.
            </p>
            <div className="mt-6 space-y-4">
              <Field label="Full legal name" htmlFor="legal" required>
                <Input id="legal" value={person.legalName} onChange={(event) => setPerson({ ...person, legalName: event.target.value })} />
              </Field>
              <Field label="Position" htmlFor="title" required>
                <Input id="title" value={person.title} onChange={(event) => setPerson({ ...person, title: event.target.value })} />
              </Field>
              <Field label="Work email" htmlFor="email" required hint="A personal email is allowed. It does not prove you represent the business.">
                <Input id="email" type="email" value={person.workEmail} onChange={(event) => setPerson({ ...person, workEmail: event.target.value })} />
              </Field>
              <Field label="Phone" htmlFor="phone" required>
                <Input id="phone" value={person.phone} onChange={(event) => setPerson({ ...person, phone: event.target.value })} />
              </Field>
              <Field label="Relationship to the business" htmlFor="relationship" required>
                <Select id="relationship" value={options.includes(person.relationship) ? person.relationship : options[0]} onChange={(event) => setPerson({ ...person, relationship: event.target.value as EmployerRelationship })}>
                  {options.map((option) => (
                    <option key={option} value={option}>{RELATIONSHIP_LABEL[option]}</option>
                  ))}
                </Select>
              </Field>
              <p className="text-sm text-muted-foreground">Choosing owner or director does not prove you hold that position.</p>
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-navy">Confirm your identity</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">This is separate from confirming your email. Matchbase starts a check with an identity provider and stores the outcome, not the document.</p>
            <div className="mt-6 space-y-3 text-sm">
              {identityNote ? <p className="rounded-lg border border-border p-4">{identityNote}</p> : <p className="text-muted-foreground">No identity check has been started yet.</p>}
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const res = await startBusinessIdentity();
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    setIdentityNote(res.data?.note ?? "");
                  })
                }
              >
                {pending ? "Contacting provider…" : "Start identity check"}
              </Button>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-navy">Show you can represent this business</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">A checked ABN and an identity check do not, by themselves, authorise you to represent the organisation.</p>
            {authorityNoteText ? <p className="mt-4 rounded-lg border border-border p-4 text-sm">{authorityNoteText}</p> : null}
            <div className="mt-4">
              <Field label="How you are connected" htmlFor="evidence" hint="For a sole trader, say how the ABN is yours. For a company, name the evidence a reviewer should see. A company email is supporting detail only.">
                <Textarea id="evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)} />
              </Field>
            </div>
          </>
        ) : null}

        {step === 5 ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-navy">Review and submit</h1>
            <dl className="mt-6 space-y-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Business</dt>
                <dd>{initial?.business?.legalName ?? business.legalName} · ABN {formatAbn(initial?.business?.abn || business.abn)} · {initial?.business?.abnStatus ?? business.abnStatus ?? "Checked at signup"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">You</dt>
                <dd>{person.legalName} · {person.title} · {RELATIONSHIP_LABEL[person.relationship]} · {person.workEmail}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Identity</dt>
                <dd>{identityNote || "Not started"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Authority</dt>
                <dd>{authorityNoteText || evidence || "Not recorded"}</dd>
              </div>
            </dl>
          </>
        ) : null}

        {error ? <p className="mt-4 text-sm text-danger-fg">{error}</p> : null}

        <div className="mt-8 flex items-center justify-between gap-3">
          <Button type="button" variant="ghost" disabled={pending || step === 2} onClick={() => setStep((value) => Math.max(2, value - 1) as 2 | 3 | 4 | 5)}>
            Back
          </Button>
          {step < 5 ? (
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  if (step === 2) {
                    const relationship = options.includes(person.relationship) ? person.relationship : options[0]!;
                    const res = await savePersonDetails({ ...person, relationship });
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    setStep(3);
                    router.refresh();
                    return;
                  }
                  if (step === 3) {
                    if (!identityNote && !initial?.identity) {
                      setError("Start the identity check before continuing. If no provider is configured, that result is saved and is not a pass.");
                      return;
                    }
                    setStep(4);
                    return;
                  }
                  const res = await saveAuthority(evidence);
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  setAuthorityNoteText(res.data?.note ?? "");
                  setStep(5);
                  router.refresh();
                })
              }
            >
              {pending ? "Saving…" : "Continue"}
            </Button>
          ) : (
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                run(async () => {
                  const res = await submitBusinessVerification();
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  setDone(res.data?.accessRequest ? "access" : "review");
                  router.refresh();
                })
              }
            >
              {pending ? "Submitting…" : "Submit for Verification"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
