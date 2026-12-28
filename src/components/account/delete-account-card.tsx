"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { deleteMyAccount } from "@/server/actions/account";

/** Delete my account, with a typed confirmation. Shown on candidate and employer settings. */
export function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card id="delete-account" className="self-start border-danger-fg/30">
      <CardHeader>
        <CardTitle>Delete my account</CardTitle>
        <CardDescription>Permanently removes your sign-in and your Matchbase profile.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>Removed now: your login, profile, résumé, photo, saved documents, job alerts and team access.</li>
          <li>Kept by employers you worked for: your hours, timesheets and pay, because the law requires them to keep these for 7 years. They&apos;re no longer linked to a login.</li>
          <li>Applications you already sent stay with that employer.</li>
          <li>If you own a business with other people in it, make someone else an owner first.</li>
        </ul>
        {!open ? (
          <Button type="button" variant="secondary" className="text-danger-fg" onClick={() => setOpen(true)}>
            <Trash2 className="size-4" aria-hidden /> Delete my account
          </Button>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const res = await deleteMyAccount({ confirm });
                if (res.ok) window.location.assign("/?account=deleted");
                else setError(res.error);
              });
            }}
          >
            <Field label="Type DELETE to confirm" htmlFor="delete-confirm" error={error ?? undefined}>
              <Input id="delete-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="danger" disabled={pending || confirm.trim().toUpperCase() !== "DELETE"}>
                {pending ? "Deleting…" : "Delete permanently"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
