"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, CheckCircle2, FileText, Mail, MapPin, Phone, Shield, UserRound } from "lucide-react";
import type { VerificationAiAssessment, VerificationDocType, VerificationMethod, VerificationStatus } from "@/lib/domain/types";
import { ACCEPTED_DOC_TYPES, REJECTED_DOC_HINT, VERIFICATION_METHODS } from "@/lib/verification/methods";
import {
  confirmFullyVerifyEmailCode,
  sendFullyVerifyEmailCode,
  submitFullyVerifyPack,
  uploadFullyVerifyDocument,
} from "@/server/actions/verification";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { DemoNotice } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const METHOD_ICONS: Record<VerificationMethod, typeof Mail> = {
  domain_email: Mail,
  business_documents: FileText,
  director_identity: UserRound,
  address_proof: MapPin,
  manual_review: Phone,
};

type EvidenceDraft = {
  docType: VerificationDocType;
  fileName: string;
  storageKey?: string;
  mimeType?: string;
  sizeBytes?: number;
  declaredName: string;
  declaredAbn: string;
  declaredAddress: string;
};

export function FullyVerifyWizard({
  status,
  statusLabel,
  statusDescription,
  orgName,
  legalName,
  checkedAbn,
  domainEmailVerified,
  domainEmail,
  latestAssessment,
  alreadyVerified,
}: {
  status: VerificationStatus;
  statusLabel: string;
  statusDescription: string;
  orgName: string;
  legalName?: string;
  checkedAbn?: string;
  domainEmailVerified: boolean;
  domainEmail?: string;
  latestAssessment?: VerificationAiAssessment;
  alreadyVerified: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [method, setMethod] = useState<VerificationMethod | null>(null);
  const [email, setEmail] = useState(domainEmail ?? "");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | undefined>();
  const [emailDone, setEmailDone] = useState(domainEmailVerified);
  const [evidence, setEvidence] = useState<EvidenceDraft[]>([]);
  const [officerName, setOfficerName] = useState("");
  const [declaration, setDeclaration] = useState(false);
  const [note, setNote] = useState("");
  const result = latestAssessment;

  const docTypes = ACCEPTED_DOC_TYPES.filter((d) => (method ? d.forMethods.includes(method) : false));

  function addEmptyDoc(docType: VerificationDocType) {
    setEvidence((prev) => [
      ...prev,
      {
        docType,
        fileName: "",
        declaredName: legalName || orgName,
        declaredAbn: checkedAbn ?? "",
        declaredAddress: "",
      },
    ]);
  }

  if (alreadyVerified) {
    return (
      <Card data-testid="fully-verify-done">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-positive-fg" aria-hidden /> Verified organisation
          </CardTitle>
          <CardDescription>Matchbase has fully verified {orgName}. You can publish jobs and contact candidates.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6" data-testid="fully-verify-wizard">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Shield className="size-4 text-primary" aria-hidden /> Current status
            </CardTitle>
            <CardDescription className="mt-1">{statusDescription}</CardDescription>
          </div>
          <Badge tone={status === "pending_review" ? "warning" : status === "abn_validated" ? "primary" : "neutral"}>{statusLabel}</Badge>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>
            Until Fully verify finishes you can save job drafts, but you can&apos;t publish or contact candidates as {orgName}.
            {emailDone ? (
              <span className="mt-1 block text-positive-fg">Company email verified{domainEmail ? ` (${domainEmail})` : ""}.</span>
            ) : null}
          </p>
        </CardContent>
      </Card>

      {!method ? (
        <section className="space-y-3" aria-labelledby="verify-methods-title">
          <div>
            <h2 id="verify-methods-title" className="text-lg font-semibold">
              Choose how to Fully verify
            </h2>
            <p className="text-sm text-muted-foreground">
              Pick one path to start. For the fastest demo path, verify a company email and upload matching ASIC or bank documents (dual-signal).
            </p>
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {VERIFICATION_METHODS.map((m) => {
              const Icon = METHOD_ICONS[m.id];
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    disabled={pending || m.comingSoon}
                    onClick={() => setMethod(m.id)}
                    className={cn(
                      "flex h-full w-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 text-left transition-colors hover:border-border-strong",
                      m.comingSoon && "opacity-60",
                    )}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <Icon className="size-4 text-primary" aria-hidden />
                      {m.title}
                    </span>
                    <span className="text-sm text-muted-foreground">{m.description}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{VERIFICATION_METHODS.find((m) => m.id === method)?.title}</CardTitle>
            <CardDescription>{VERIFICATION_METHODS.find((m) => m.id === method)?.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {method === "domain_email" ? (
              <div className="space-y-3">
                <Field label="Company work email" htmlFor="fv-email" required hint="Must be on your company domain — not a personal Gmail/Yahoo address.">
                  <Input id="fv-email" type="email" value={email} disabled={pending || emailDone} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                {demoCode ? (
                  <DemoNotice className="w-full flex-wrap py-2">
                    Demo delivery. Verification code <span className="font-mono font-semibold tracking-widest">{demoCode}</span>
                  </DemoNotice>
                ) : null}
                {!emailDone ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await sendFullyVerifyEmailCode(email);
                          if (!res.ok) {
                            toast.error(res.error);
                            return;
                          }
                          setDemoCode(res.data?.demoCode);
                          toast.success("Code ready");
                        })
                      }
                    >
                      Send code
                    </Button>
                    <Field label="Code" htmlFor="fv-code" className="min-w-[8rem]">
                      <Input id="fv-code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
                    </Field>
                    <Button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await confirmFullyVerifyEmailCode(email, code);
                          if (!res.ok) {
                            toast.error(res.error);
                            return;
                          }
                          setEmailDone(true);
                          toast.success("Company email verified");
                          router.refresh();
                        })
                      }
                    >
                      Confirm code
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-positive-fg">Email verified. Submit documents next for dual-signal Fully verify, or submit this path and wait for review.</p>
                )}
              </div>
            ) : null}

            {method === "business_documents" || method === "address_proof" || method === "director_identity" ? (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">{REJECTED_DOC_HINT}</p>
                <div className="flex flex-wrap gap-2">
                  {docTypes.map((d) => (
                    <Button key={d.id} type="button" size="sm" variant="secondary" disabled={pending} onClick={() => addEmptyDoc(d.id)}>
                      Add {d.label}
                    </Button>
                  ))}
                </div>
                {evidence.map((row, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border border-border p-3">
                    <p className="text-sm font-medium">{ACCEPTED_DOC_TYPES.find((d) => d.id === row.docType)?.label}</p>
                    <Field label="PDF or DOCX file" htmlFor={`file-${idx}`}>
                      <Input
                        id={`file-${idx}`}
                        type="file"
                        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        disabled={pending}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          start(async () => {
                            const fd = new FormData();
                            fd.set("file", file);
                            const res = await uploadFullyVerifyDocument(fd);
                            if (!res.ok) {
                              toast.error(res.error);
                              return;
                            }
                            setEvidence((prev) =>
                              prev.map((p, i) =>
                                i === idx
                                  ? {
                                      ...p,
                                      fileName: res.data!.fileName,
                                      storageKey: res.data!.storageKey,
                                      mimeType: res.data!.mimeType,
                                      sizeBytes: res.data!.sizeBytes,
                                    }
                                  : p,
                              ),
                            );
                            toast.success("File uploaded");
                          });
                        }}
                      />
                    </Field>
                    {row.fileName ? <p className="text-xs text-muted-foreground">Uploaded: {row.fileName}</p> : null}
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Field label="Name on document" htmlFor={`name-${idx}`}>
                        <Input
                          id={`name-${idx}`}
                          value={row.declaredName}
                          onChange={(e) => setEvidence((prev) => prev.map((p, i) => (i === idx ? { ...p, declaredName: e.target.value } : p)))}
                        />
                      </Field>
                      <Field label="ABN on document" htmlFor={`abn-${idx}`}>
                        <Input
                          id={`abn-${idx}`}
                          value={row.declaredAbn}
                          onChange={(e) => setEvidence((prev) => prev.map((p, i) => (i === idx ? { ...p, declaredAbn: e.target.value } : p)))}
                        />
                      </Field>
                      <Field label="Address on document" htmlFor={`addr-${idx}`}>
                        <Input
                          id={`addr-${idx}`}
                          value={row.declaredAddress}
                          onChange={(e) => setEvidence((prev) => prev.map((p, i) => (i === idx ? { ...p, declaredAddress: e.target.value } : p)))}
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {method === "director_identity" ? (
              <div className="space-y-3">
                <Field label="Director or authorised officer full name" htmlFor="officer" required>
                  <Input id="officer" value={officerName} onChange={(e) => setOfficerName(e.target.value)} />
                </Field>
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox className="mt-0.5" checked={declaration} onCheckedChange={(c) => setDeclaration(c === true)} />
                  <span>I declare I am authorised to represent {orgName} on Matchbase and the details I provide are true.</span>
                </label>
              </div>
            ) : null}

            {method === "manual_review" ? (
              <Field label="Note for reviewers (optional)" htmlFor="note">
                <Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Best times to call, extra context…" />
              </Field>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" disabled={pending} onClick={() => setMethod(null)}>
                Back to methods
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    if ((method === "business_documents" || method === "address_proof" || method === "director_identity") && evidence.some((e) => !e.fileName)) {
                      toast.error("Upload each document file before submitting.");
                      return;
                    }
                    const res = await submitFullyVerifyPack({
                      method,
                      evidence: evidence.map((e) => ({
                        docType: e.docType,
                        fileName: e.fileName || "document.pdf",
                        storageKey: e.storageKey,
                        mimeType: e.mimeType,
                        sizeBytes: e.sizeBytes,
                        declaredName: e.declaredName,
                        declaredAbn: e.declaredAbn,
                        declaredAddress: e.declaredAddress,
                      })),
                      officerName,
                      declarationAccepted: declaration,
                      note,
                    });
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    if (res.data?.autoVerified) toast.success("Account fully verified");
                    else toast.message("Submitted for assessment");
                    router.refresh();
                    setMethod(null);
                  })
                }
              >
                {pending ? "Submitting…" : "Submit for assessment"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {result ? (
        <Card data-testid="fully-verify-assessment">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="size-4 text-primary" aria-hidden /> Assessment
            </CardTitle>
            <CardDescription>
              {result.recommendation === "approve" ? "Documents look consistent" : result.recommendation === "need_more_info" ? "More proof needed" : "Needs reviewer attention"} · score{" "}
              {result.score}/100
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>{result.summary}</p>
            <ul className="space-y-1">
              {result.fields.map((f) => (
                <li key={`${f.field}-${f.detail}`} className="flex gap-2">
                  <Badge tone={f.status === "matched" ? "positive" : f.status === "partial" ? "warning" : f.status === "missing" ? "neutral" : "danger"}>{f.status}</Badge>
                  <span>
                    <span className="font-medium">{f.field}</span> — {f.detail}
                  </span>
                </li>
              ))}
            </ul>
            {result.checklist?.length ? (
              <div>
                <p className="font-medium">Next steps</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {result.checklist.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
