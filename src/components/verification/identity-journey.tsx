"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { JourneyFrame } from "@/components/verification/journey-frame";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form-controls";
import { IDENTITY_COUNTRIES } from "@/lib/profile/identity-outcome";
import { IDENTITY_VERIFICATION_PRICE } from "@/lib/profile/verification-centre";
import { beginIdentityVerification, cancelIdentityJourney, refreshIdentityVerification, saveIdentityJourney, startIdentityPayment } from "@/server/actions/identity-verification";
import type { Candidate } from "@/lib/domain/types";

const STEPS = ["Introduction", "Country", "Document", "Prepare", "Consent", "Capture", "Result"] as const;

function documentsFor(processor: string): { id: "passport" | "drivers_licence" | "government_photo_id"; title: string; detail: string }[] {
  return [
    { id: "passport", title: "Passport", detail: `You will need the photo page. ${processor} decides whether it accepts this passport. Matchbase has not pre-approved it.` },
    { id: "drivers_licence", title: "Driver's licence", detail: `You will need the card. ${processor} decides whether it accepts this licence for the country you selected.` },
    { id: "government_photo_id", title: "Other government photo ID", detail: `Only if ${processor} offers another photo ID for that country. Matchbase will not invent one.` },
  ];
}

export function IdentityJourney({
  record,
  configured,
  blocker,
  missing,
  processor,
  paymentRequired,
  paid,
  checkoutCancelled,
}: {
  record?: Candidate["identityVerification"];
  configured: boolean;
  blocker: string;
  missing: string[];
  processor: string;
  paymentRequired: boolean;
  paid: boolean;
  checkoutCancelled?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [step, setStep] = useState(() => initialStep(record));
  const [country, setCountry] = useState(record?.country ?? "");
  const [documentKind, setDocumentKind] = useState(record?.documentKind ?? "");
  const [consent, setConsent] = useState(Boolean(record?.consentAt));
  const [error, setError] = useState<string | null>(null);
  const checker = processor === "No identity provider" ? "a contracted identity provider" : processor;
  const documents = documentsFor(checker);

  const save = (next: number, extra?: { consent?: boolean }) => {
    setError(null);
    start(async () => {
      const res = await saveIdentityJourney({
        country: country || undefined,
        documentKind: documentKind || undefined,
        consent: extra?.consent,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStep(next);
      router.refresh();
    });
  };

  const launch = () => {
    setError(null);
    start(async () => {
      const saved = await saveIdentityJourney({ country, documentKind: documentKind || undefined, consent: true });
      if (!saved.ok) {
        setError(saved.error);
        return;
      }
      if (paymentRequired && !paid) {
        const checkout = await startIdentityPayment();
        if (!checkout.ok || !checkout.data?.url) {
          setError(checkout.ok ? "Stripe did not return a checkout page." : checkout.error);
          return;
        }
        window.location.assign(checkout.data.url);
        return;
      }
      const res = await beginIdentityVerification();
      if (!res.ok || !res.data?.url) {
        setError(res.ok ? "The provider did not return a capture link." : res.error);
        router.refresh();
        return;
      }
      window.location.assign(res.data.url);
    });
  };

  const refresh = (announce = true) => {
    setError(null);
    start(async () => {
      const res = await refreshIdentityVerification();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (announce) toast.success(`Checked with ${checker}`);
      router.refresh();
    });
  };

  useEffect(() => {
    if (configured && record?.status === "processing" && record.providerRef) refresh(false);
    // Check once when the candidate returns from the hosted capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = () => {
    start(async () => {
      const res = await cancelIdentityJourney();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setStep(0);
      setConsent(false);
      router.refresh();
    });
  };

  const frame = {
    eyebrow: "Identity",
    title: "Verify your identity",
    description: `Identity verification lets employers know you are a real user. It costs ${IDENTITY_VERIFICATION_PRICE.label}.`,
    step,
    stepCount: STEPS.length,
    stepLabel: STEPS[step] ?? "Result",
    error,
    pending,
    onCancel: record?.status === "verified" || record?.status === "processing" ? undefined : cancel,
  };

  if (step === 0) {
    return (
      <JourneyFrame {...frame} continueLabel="Get started" onContinue={() => setStep(1)} help={<p>Employers see that your identity was verified. They do not see the document, the photograph, or a biometric template.</p>}>
        <ul className="space-y-2 text-sm">
          <li>Why: so employers know you are a real user.</li>
          <li>Cost: {IDENTITY_VERIFICATION_PRICE.label}.{paymentRequired ? " Payment is taken in Stripe before the check starts." : ""}</li>
          <li>What you need: a government photo ID from the country that issued it, a camera, and permission to use it.</li>
          <li>Who checks it: {checker}. Matchbase does not run its own document or face check.</li>
          <li>What stays private: the identity document and any selfie. Employers see the result, not the images.</li>
        </ul>
      </JourneyFrame>
    );
  }

  if (step === 1) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(0)} onContinue={() => (country ? save(2) : setError("Choose the country that issued the document."))} help={<p>The country limits which documents the provider can offer. Unsupported documents are not listed as accepted.</p>}>
        <Field label="Country that issued the document" htmlFor="identity-country" required>
          <Select id="identity-country" value={country} onChange={(event) => setCountry(event.target.value)}>
            <option value="">Select a country</option>
            {IDENTITY_COUNTRIES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      </JourneyFrame>
    );
  }

  if (step === 2) {
    return (
      <JourneyFrame
        {...frame}
        onBack={() => setStep(1)}
        onContinue={() => (configured && documentKind ? save(3) : setError(configured ? "Choose the document you intend to use." : blocker))}
        continueDisabled={!configured}
        help={<p>{configured ? `A preference is not confirmation. ${checker} accepts or rejects the document in its own capture screen.` : "No provider is connected, so no document can be accepted or rejected."}</p>}
      >
        {configured ? (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Document you intend to use</legend>
            {documents.map((item) => (
              <label key={item.id} className="flex cursor-pointer gap-3 rounded-lg border border-border p-3 text-sm has-[:checked]:border-primary">
                <input type="radio" name="document" className="mt-1" checked={documentKind === item.id} onChange={() => setDocumentKind(item.id)} />
                <span>
                  <span className="font-medium">{item.title}</span>
                  <span className="mt-1 block text-muted-foreground">{country === "AU" && item.id === "drivers_licence" ? `For Australia, this is the practical alternative to a passport. ${checker} still has to accept the card.` : item.detail}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="space-y-2 text-sm">
            <p>{blocker}</p>
            {missing.length ? <p>Missing: {missing.join(", ")}.</p> : null}
            <p>No document is offered, because no provider has confirmed one. This page cannot mark your identity verified.</p>
          </div>
        )}
      </JourneyFrame>
    );
  }

  if (step === 3) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(2)} onContinue={() => setStep(4)} help={<p>Use a phone if the camera on this computer is awkward. The same check opens on either device.</p>}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>The identification document itself, not a photocopy.</li>
          <li>A phone or computer with a working camera.</li>
          <li>Permission for the provider’s site to use the camera.</li>
          <li>Enough light to avoid glare, and a stable connection.</li>
        </ul>
        <p className="text-sm text-muted-foreground">Passport chip reading is not part of this check.</p>
      </JourneyFrame>
    );
  }

  if (step === 4) {
    return (
      <JourneyFrame {...frame} onBack={() => setStep(3)} continueLabel="Agree and continue" continueDisabled={!consent} onContinue={() => (consent ? save(5, { consent: true }) : setError("Consent is required."))} help={<p>You can leave before opening the provider. A draft is kept. Nothing is verified until {checker} approves the check.</p>}>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{checker} collects the document image and, when its flow requires it, a live selfie.</li>
          <li>Matchbase receives the result, the provider reference, and the country you selected. It does not store the document images.</li>
          <li>Your profile shows “Identity verified” only after an approval. Employers do not see the images.</li>
          <li>The provider retains images under its own policy. Matchbase keeps the result so the badge can be explained later.</li>
        </ul>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          I agree to {checker} processing this identity check and to Matchbase storing the result.
        </label>
      </JourneyFrame>
    );
  }

  if (step === 5) {
    const needsPayment = paymentRequired && !paid;
    return (
      <JourneyFrame
        {...frame}
        onBack={() => setStep(4)}
        continueLabel={!configured ? "Provider required" : needsPayment ? `Pay ${IDENTITY_VERIFICATION_PRICE.label}` : `Continue in ${checker}`}
        continueDisabled={!configured}
        onContinue={launch}
      >
        {checkoutCancelled ? <p className="text-sm text-warning-fg">Checkout was cancelled. The identity check has not started.</p> : null}
        {paid && paymentRequired ? <p className="text-sm text-positive-fg">Payment received. Continue to open {checker} for document capture.</p> : null}
        <p className="text-sm">
          {needsPayment
            ? `Identity verification costs ${IDENTITY_VERIFICATION_PRICE.label}. Stripe takes the payment. After it succeeds, continue here to open ${checker} for document capture.`
            : `Document photos, selfie comparison and liveness happen in ${checker}. Matchbase does not show its own camera. When you continue, this page opens their secure capture. Come back here afterwards to see the result.`}
        </p>
      </JourneyFrame>
    );
  }

  const verified = record?.status === "verified";
  return (
    <JourneyFrame {...frame} onBack={verified ? undefined : () => setStep(configured ? 5 : 2)} onContinue={verified || !configured ? undefined : () => refresh()} continueLabel="Check result" onCancel={undefined}>
      <h2 className="text-lg font-semibold">{verified ? "Your identity has been verified." : record?.status === "processing" ? `${checker} is processing the check.` : "No verification yet."}</h2>
      <p className="text-sm text-muted-foreground">{record?.note || blocker}</p>
      {verified ? <p className="text-sm">Your identity documents and biometric information are not publicly visible. Employers can see that the check passed, and why the badge is there.</p> : null}
      {!verified && configured ? (
        <Button type="button" variant="secondary" disabled={pending} onClick={() => refresh()}>
          Check with {checker}
        </Button>
      ) : null}
    </JourneyFrame>
  );
}

function initialStep(record?: Candidate["identityVerification"]) {
  if (!record) return 0;
  if (record.status === "verified" || record.status === "processing" || record.status === "unsuccessful" || record.status === "unavailable") return 6;
  if (record.consentAt && record.country && record.documentKind) return 5;
  if (record.country && record.documentKind) return 3;
  if (record.country) return 2;
  return 0;
}
