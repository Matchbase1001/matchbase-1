"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { JourneyFrame } from "@/components/verification/journey-frame";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { CREDENTIAL_KINDS, qualificationKey, qualificationMethods, type CredentialKind } from "@/lib/profile/qualification-methods";
import { QUALIFICATION_STATUS_LABEL, qualificationCentreStatus } from "@/lib/profile/verification-centre";
import type { QualificationFact } from "@/lib/domain/types";
import { updateProfileQualifications, uploadQualificationDocument } from "@/server/actions/candidate";

const STEPS = ["Type", "Method", "Submit", "Review"] as const;

export function QualificationJourney({ item, others }: { item: QualificationFact; others: QualificationFact[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState(item.credentialKind ? 1 : 0);
  const [kind, setKind] = useState<CredentialKind>(item.credentialKind ?? "certificate");
  const [method, setMethod] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const itemKey = qualificationKey(item);
  const methods = qualificationMethods(kind);
  const chosen = methods.find((entry) => entry.id === method);
  const status = qualificationCentreStatus(item);

  const persistKind = () => {
    setError(null);
    start(async () => {
      const res = await updateProfileQualifications(others.map((entry) => (qualificationKey(entry) === itemKey ? { ...toInput(entry), credentialKind: kind } : toInput(entry))));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStep(1);
      router.refresh();
    });
  };

  const upload = (file: File | undefined) => {
    if (!file || method !== "document") return;
    const body = new FormData();
    body.set("file", file);
    start(async () => {
      const stored = await uploadQualificationDocument(body);
      if (!stored.ok || !stored.data) {
        setError(stored.ok ? "The file was not stored." : stored.error);
        return;
      }
      const res = await updateProfileQualifications(others.map((entry) => (qualificationKey(entry) === itemKey ? { ...toInput(entry), credentialKind: kind, document: stored.data } : toInput(entry))));
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success("Document stored. It is evidence, not a verification.");
      setStep(3);
      router.refresh();
    });
  };

  const frame = {
    eyebrow: "Qualifications",
    title: item.name,
    description: item.issuer || "Add the organisation that issued this before asking for a check.",
    step,
    stepCount: STEPS.length,
    stepLabel: STEPS[step] ?? "Review",
    error,
    pending,
  };

  if (step === 0) {
    return (
      <JourneyFrame {...frame} onContinue={persistKind}>
        <Field label="What kind of credential is this?" htmlFor="credential-kind">
          <Select id="credential-kind" value={kind} onChange={(event) => setKind(event.target.value as CredentialKind)}>
            {CREDENTIAL_KINDS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </Select>
        </Field>
        <p className="text-sm text-muted-foreground">{CREDENTIAL_KINDS.find((entry) => entry.id === kind)?.detail}</p>
      </JourneyFrame>
    );
  }

  if (step === 1) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(0)} continueDisabled={!chosen} onContinue={() => (chosen ? setStep(2) : setError("Choose a method."))}>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">How should this be checked?</legend>
          {methods.map((entry) => (
            <label key={entry.id} className="flex cursor-pointer gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary">
              <input type="radio" name="method" className="mt-1" checked={method === entry.id} onChange={() => setMethod(entry.id)} />
              <span>
                <span className="font-medium">{entry.title}</span>
                <span className="mt-1 block text-muted-foreground">{entry.detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </JourneyFrame>
    );
  }

  if (step === 2) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(1)} onContinue={chosen?.available ? undefined : () => setStep(3)} continueLabel={chosen?.available ? undefined : "See current status"}>
        {chosen?.available ? (
          <label className="block text-sm">
            Upload a PDF or image. The record stays “evidence uploaded” until an issuer or an authorised review confirms it.
            <Input
              className="mt-2"
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              disabled={pending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                upload(file);
              }}
            />
          </label>
        ) : (
          <p className="text-sm">{chosen?.detail ?? "That method is not connected."} Nothing on this step marks the credential verified.</p>
        )}
      </JourneyFrame>
    );
  }

  const verified = item.source === "verified";
  return (
    <JourneyFrame {...frame} onBack={() => setStep(1)}>
      <Badge tone={verified ? "positive" : status === "expired" ? "warning" : "outline"}>{verified ? "Issuer verified" : QUALIFICATION_STATUS_LABEL[status]}</Badge>
      <p className="text-sm text-muted-foreground">
        {verified
          ? "The issuer or official record confirmed this credential. Employers can see that result, not the private file."
          : "A document on file is not a verification. USI transcripts, My eQuals shares and issuer replies are recorded only when that connection returns a result."}
      </p>
      {item.expiresAt ? <p className="text-sm">Expiry recorded: {item.expiresAt.slice(0, 10)}.</p> : null}
    </JourneyFrame>
  );
}

function toInput(item: QualificationFact) {
  return {
    name: item.name,
    issuer: item.issuer,
    achievedAt: item.achievedAt,
    expiresAt: item.expiresAt,
    number: item.number,
    credentialKind: item.credentialKind,
    document: item.document,
  };
}
