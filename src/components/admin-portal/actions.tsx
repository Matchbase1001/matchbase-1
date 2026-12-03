"use client";

import { useActionState } from "react";
import { moderateListing, reviewPortalBusiness, reviewPortalEvidence } from "@/server/actions/portal-records";
import { Button } from "@/components/ui/button";
import { ActionNote } from "@/components/admin-portal/bits";

export function ListingModeration({ jobId, changes }: { jobId: string; changes: { change: "pause" | "close" | "restore"; label: string }[] }) {
  const [state, action, pending] = useActionState(moderateListing, undefined);
  if (!changes.length) return null;
  return (
    <form action={action} className="mt-6 max-w-lg space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold">Listing moderation</h2>
      <input type="hidden" name="jobId" value={jobId} />
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Action
        <select name="change" className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-foreground" defaultValue={changes[0]?.change}>
          {changes.map((item) => (
            <option key={item.change} value={item.change}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Reason
        <textarea name="reason" required minLength={10} maxLength={500} className="min-h-20 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="confirm" value="yes" required />
        Confirm this change
      </label>
      <ActionNote error={state && !state.ok ? state.error : undefined} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save decision"}
      </Button>
    </form>
  );
}

export function BusinessReviewForm({ orgId }: { orgId: string }) {
  const [state, action, pending] = useActionState(reviewPortalBusiness, undefined);
  return (
    <form action={action} className="mt-6 max-w-lg space-y-3 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-sm font-semibold">Record a review</h2>
      <p className="text-xs text-muted-foreground">Verification still uses the existing business rules. A business is not marked verified unless that review can record the checked ABN.</p>
      <input type="hidden" name="orgId" value={orgId} />
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Decision
        <select name="decision" className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-foreground" defaultValue="pending">
          <option value="pending">Keep in review</option>
          <option value="verify">Verify business</option>
          <option value="restrict">Restrict publishing</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        What you checked
        <textarea name="note" required minLength={10} maxLength={500} className="min-h-20 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground" />
      </label>
      <ActionNote error={state && !state.ok ? state.error : undefined} />
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? "Saving…" : "Save review"}
      </Button>
    </form>
  );
}

export function EvidenceReviewForm({ candidateId, experienceId }: { candidateId: string; experienceId: string }) {
  const [state, action, pending] = useActionState(reviewPortalEvidence, undefined);
  return (
    <form action={action} className="mt-3 max-w-lg space-y-3">
      <input type="hidden" name="candidateId" value={candidateId} />
      <input type="hidden" name="experienceId" value={experienceId} />
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Decision
        <select name="decision" className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-foreground" defaultValue="documents_reviewed">
          <option value="documents_reviewed">Documents reviewed</option>
          <option value="unable_to_verify">Could not verify from the file</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Reason
        <textarea name="reason" required minLength={10} maxLength={500} className="min-h-16 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground" />
      </label>
      <p className="text-xs text-muted-foreground">This does not mark the role employer-verified.</p>
      <ActionNote error={state && !state.ok ? state.error : undefined} />
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        {pending ? "Saving…" : "Save review"}
      </Button>
    </form>
  );
}
