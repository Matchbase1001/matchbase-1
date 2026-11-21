"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { hideEmploymentVerification, requestEmploymentVerification, uploadExperienceEvidence, withdrawEmploymentVerification } from "@/server/actions/employment-verification";
import type { ExperienceEntry } from "@/lib/domain/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";

export function ExperienceVerification({ entry }: { entry: ExperienceEntry }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [link, setLink] = useState<string | null>(null);
  const status = entry.verification?.status ?? "self_reported";

  const request = () =>
    start(async () => {
      const res = await requestEmploymentVerification(entry.id);
      if (!res.ok || !res.data) {
        toast.error(res.ok ? "The link could not be created." : res.error);
        return;
      }
      setLink(res.data);
      toast.success("Verification link ready");
      router.refresh();
    });

  const withdraw = () =>
    start(async () => {
      const res = await withdrawEmploymentVerification(entry.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLink(null);
      toast.success("Request withdrawn");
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
      toast.success("Evidence saved for review. It is not marked verified.");
      router.refresh();
    });
  };

  return (
    <div className="mt-2 space-y-2">
      {status === "verified" ? (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => hide(!entry.verification?.hiddenFromShare)}>
          {entry.verification?.hiddenFromShare ? "Show confirmation on your profile" : "Hide confirmation from employers"}
        </Button>
      ) : null}
      {status === "requested" || status === "pending" ? (
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={withdraw}>
          Withdraw request
        </Button>
      ) : null}
      {status === "self_reported" || status === "unable_to_verify" ? (
        <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={request}>
          Request employment verification
        </Button>
      ) : null}
      {link ? (
        <div className="space-y-1">
          <Input readOnly aria-label="Verification link" value={link} onFocus={(event) => event.currentTarget.select()} />
          <p className="text-xs text-muted-foreground">Email is not sent from this demo. Copy this link and send it yourself. The page only shows this role.</p>
        </div>
      ) : null}
      {status !== "verified" ? (
        <label className="block text-xs text-muted-foreground">
          Upload a confirmation letter. A file stays private and does not verify the role by itself.
          <Input
            className="mt-1"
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
      ) : null}
    </div>
  );
}
