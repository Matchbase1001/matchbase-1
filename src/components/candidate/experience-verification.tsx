"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { disputeEmploymentVerification, hideEmploymentVerification, requestEmploymentVerification, resendEmploymentVerification, uploadExperienceEvidence, withdrawEmploymentVerification } from "@/server/actions/employment-verification";
import type { ExperienceEntry } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";

export function ExperienceVerification({ entry }: { entry: ExperienceEntry }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(entry.verification?.contactEmail ?? "");
  const [contactName, setContactName] = useState(entry.verification?.contactName ?? "");
  const [consent, setConsent] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [emailNote, setEmailNote] = useState<string | null>(null);
  const [dispute, setDispute] = useState("");
  const status = entry.verification?.status ?? "self_reported";

  const finish = (result: { ok: true; data?: { link: string; reason: string } } | { ok: false; error: string }, success: string) => {
    if (!result.ok || !result.data) {
      toast.error(result.ok ? "The link could not be created." : result.error);
      return;
    }
    setLink(result.data.link);
    setEmailNote(result.data.reason);
    setOpen(false);
    toast.success(success);
    router.refresh();
  };

  const request = () =>
    start(async () => {
      const res = await requestEmploymentVerification(entry.id, { email, contactName, consent });
      finish(res, "Verification request created");
    });

  const resend = () =>
    start(async () => {
      const res = await resendEmploymentVerification(entry.id);
      finish(res, "A new link is ready");
    });

  const withdraw = () =>
    start(async () => {
      const res = await withdrawEmploymentVerification(entry.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLink(null);
      toast.success("Request cancelled");
      router.refresh();
    });

  const hide = (hidden: boolean) =>
    start(async () => {
      const res = await hideEmploymentVerification(entry.id, hidden);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      router.refresh();
    });

  const sendDispute = () =>
    start(async () => {
      const res = await disputeEmploymentVerification(entry.id, dispute);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Dispute recorded. This role is no longer shown as confirmed.");
      router.refresh();
    });

  const evidence = (file: File | undefined) => {
    if (!file) return;
    const body = new FormData();
    body.set("experienceId", entry.id);
    body.set("file", file);
    start(async () => {
      const res = await uploadExperienceEvidence(body);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Evidence saved for review. It is not marked employer verified.");
      router.refresh();
    });
  };

  const confirmed = entry.verification?.confirmed;

  return (
    <div className="mt-2 space-y-2">
      {confirmed && (status === "verified" || status === "partial") ? (
        <p className="text-xs text-muted-foreground">
          Employer confirmed {confirmed.workedThere ? "this employment" : "they could not confirm this employment"}
          {confirmed.title ? `, title “${confirmed.title}”` : ""}
          {confirmed.startDate ? `, from ${confirmed.startDate}` : ""}
          {confirmed.endDate ? ` to ${confirmed.endDate}` : ""}. Your original wording stays on the profile.
        </p>
      ) : null}
      {status === "verified" || status === "partial" ? (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => hide(!entry.verification?.hiddenFromShare)}>
          {entry.verification?.hiddenFromShare ? "Show confirmation on your profile" : "Hide confirmation from employers"}
        </Button>
      ) : null}
      {status === "requested" || status === "pending" ? (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={withdraw}>
          Cancel request
        </Button>
      ) : null}
      {status === "requested" ? (
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={resend}>
          Resend link
        </Button>
      ) : null}
      {status === "self_reported" || status === "unable_to_verify" || status === "expired" || status === "revoked" || status === "disputed" || status === "documents_reviewed" ? (
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => setOpen((value) => !value)}>
          Request employment verification
        </Button>
      ) : null}
      {open ? (
        <form
          className="space-y-2 rounded-lg border border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            request();
          }}
        >
          <Field label="Employer contact name" htmlFor={`contact-${entry.id}`}>
            <Input id={`contact-${entry.id}`} value={contactName} maxLength={80} onChange={(event) => setContactName(event.target.value)} />
          </Field>
          <Field label="Employer email" htmlFor={`email-${entry.id}`} required hint="A personal email is fine. Many small businesses do not use a company domain.">
            <Input id={`email-${entry.id}`} type="email" required value={email} maxLength={120} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <input type="checkbox" className="mt-0.5" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            I agree to Matchbase contacting this person to confirm this role only. They will not see the rest of my profile.
          </label>
          <Button type="submit" size="sm" disabled={pending || !consent}>
            Create verification link
          </Button>
        </form>
      ) : null}
      {link ? (
        <div className="space-y-1">
          <Input readOnly aria-label="Verification link" value={link} onFocus={(event) => event.currentTarget.select()} />
          <p className="text-xs text-muted-foreground">{emailNote}</p>
        </div>
      ) : null}
      {status === "verified" || status === "partial" || status === "documents_reviewed" || status === "unable_to_verify" ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            sendDispute();
          }}
        >
          <Field label="Dispute this result" htmlFor={`dispute-${entry.id}`} hint="A disputed role is not shown as confirmed.">
            <Input id={`dispute-${entry.id}`} value={dispute} maxLength={500} onChange={(event) => setDispute(event.target.value)} />
          </Field>
          <Button type="submit" variant="ghost" size="sm" disabled={pending}>
            Submit dispute
          </Button>
        </form>
      ) : null}
      {status !== "verified" && status !== "partial" ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>No reply from the employer? Upload a confirmation letter instead. It stays private and doesn&apos;t verify the role by itself.</span>
          <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-border bg-surface px-2.5 text-[13px] font-medium text-foreground hover:bg-neutral-bg">
            Upload letter
            <input
              className="sr-only"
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
        </div>
      ) : null}
    </div>
  );
}
