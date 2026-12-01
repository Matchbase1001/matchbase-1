"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { CREDENTIAL_KINDS, type CredentialKind } from "@/lib/profile/qualification-methods";
import type { QualificationFact } from "@/lib/domain/types";
import { updateProfileQualifications } from "@/server/actions/candidate";

export function AddQualification({ existing }: { existing: QualificationFact[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(existing.length === 0);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [kind, setKind] = useState<CredentialKind>("certificate");

  if (!open) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Add a credential
      </Button>
    );
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        start(async () => {
          const res = await updateProfileQualifications([
            ...existing.map((item) => ({
              name: item.name,
              issuer: item.issuer,
              achievedAt: item.achievedAt,
              expiresAt: item.expiresAt,
              number: item.number,
              credentialKind: item.credentialKind,
              document: item.document,
            })),
            { name, issuer, credentialKind: kind },
          ]);
          if (!res.ok) {
            setError(res.error);
            return;
          }
          setName("");
          setIssuer("");
          setOpen(false);
          router.refresh();
        });
      }}
    >
      <Field label="Credential" htmlFor="new-credential" required>
        <Input id="new-credential" value={name} maxLength={80} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="Issuer" htmlFor="new-issuer">
        <Input id="new-issuer" value={issuer} maxLength={80} onChange={(event) => setIssuer(event.target.value)} />
      </Field>
      <Field label="Type" htmlFor="new-kind">
        <Select id="new-kind" value={kind} onChange={(event) => setKind(event.target.value as CredentialKind)}>
          {CREDENTIAL_KINDS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </Select>
      </Field>
      {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save credential"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
