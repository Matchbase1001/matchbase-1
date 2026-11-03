"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PERMISSION_LABELS, type Permission } from "@/lib/access/permissions";
import { sensitivePermissionDiff } from "@/lib/access/reconcile-built-in-sets";
import {
  resolveAccessReviewItem,
  runAccessReconciliation,
} from "@/server/actions/permission-sets";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type AccessReviewCardModel = {
  id: string;
  setId: string;
  setName: string;
  builtIn: string;
  reason: string;
  currentPermissions: string[];
  proposedPermissions: string[];
  currentAssignedJobsOnly: boolean;
  proposedAssignedJobsOnly: boolean;
  createdAt: string;
  affectedMembers: { userId: string; name: string }[];
  affectedInvitations: number;
  alternativeSets: { id: string; name: string }[];
};

function PermList({ title, perms, tone }: { title: string; perms: string[]; tone?: "danger" | "positive" }) {
  if (!perms.length) return null;
  return (
    <div>
      <p className={`text-xs font-semibold uppercase tracking-wide ${tone === "danger" ? "text-danger-fg" : tone === "positive" ? "text-positive-fg" : "text-muted-foreground"}`}>
        {title}
      </p>
      <ul className="mt-1 flex flex-wrap gap-1">
        {perms.map((p) => (
          <li key={p}>
            <Badge tone={tone === "danger" ? "danger" : tone === "positive" ? "positive" : "outline"}>
              {PERMISSION_LABELS[p as Permission] ?? p}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewCard({ item }: { item: AccessReviewCardModel }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [altSetId, setAltSetId] = useState(item.alternativeSets[0]?.id ?? "");
  const diff = sensitivePermissionDiff(item.currentPermissions, item.proposedPermissions);

  const run = (input: Parameters<typeof resolveAccessReviewItem>[1]) => {
    start(async () => {
      const res = await resolveAccessReviewItem(item.id, input);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        input.kind === "accepted_proposed"
          ? "Proposed permissions applied"
          : input.kind === "kept_custom"
            ? "Custom permissions retained"
            : input.kind === "reassigned"
              ? `People moved${res.data?.moved ? ` (${res.data.moved})` : ""}`
              : "Review dismissed",
      );
      router.refresh();
    });
  };

  return (
    <Card data-testid={`access-review-${item.id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{item.setName}</CardTitle>
          <Badge tone="warning">Needs review</Badge>
          <Badge tone="neutral">{item.builtIn}</Badge>
        </div>
        <CardDescription>{item.reason}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Current</p>
            <p className="mt-1 text-muted-foreground">
              {item.currentPermissions.length} permissions ·{" "}
              {item.currentAssignedJobsOnly ? "assigned jobs only" : "all jobs in locations"}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Proposed catalog</p>
            <p className="mt-1 text-muted-foreground">
              {item.proposedPermissions.length} permissions ·{" "}
              {item.proposedAssignedJobsOnly ? "assigned jobs only" : "all jobs in locations"}
            </p>
          </div>
        </div>

        <PermList title="Sensitive removed" perms={diff.removedSensitive} tone="positive" />
        <PermList title="Sensitive added" perms={diff.addedSensitive} tone="danger" />
        <PermList title="Other removed" perms={diff.removed.filter((p) => !diff.removedSensitive.includes(p))} />
        <PermList title="Other added" perms={diff.added.filter((p) => !diff.addedSensitive.includes(p))} />

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Affected</p>
          <p className="mt-1">
            {item.affectedMembers.length
              ? item.affectedMembers.map((m) => m.name).join(", ")
              : "No current members"}
            {item.affectedInvitations
              ? ` · ${item.affectedInvitations} pending invitation${item.affectedInvitations === 1 ? "" : "s"}`
              : ""}
          </p>
        </div>

        <Field label="Resolution note" htmlFor={`note-${item.id}`} hint="Required when retaining custom access, reassigning, or dismissing.">
          <Textarea
            id={`note-${item.id}`}
            className="min-h-16"
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why this decision is correct for your organisation…"
          />
        </Field>

        {item.alternativeSets.length ? (
          <Field label="Alternative set (for reassign)" htmlFor={`alt-${item.id}`}>
            <Select id={`alt-${item.id}`} value={altSetId} onChange={(e) => setAltSetId(e.target.value)}>
              {item.alternativeSets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={pending}
            onClick={() => run({ kind: "accepted_proposed" })}
          >
            Apply proposed (narrow)
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || note.trim().length < 8}
            onClick={() => run({ kind: "kept_custom", note: note.trim() })}
          >
            Keep custom
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || note.trim().length < 8 || !altSetId}
            onClick={() => run({ kind: "reassigned", alternativeSetId: altSetId, note: note.trim() })}
          >
            Move people to other set
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending || note.trim().length < 8}
            onClick={() => run({ kind: "dismissed", note: note.trim() })}
          >
            Dismiss with reason
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function AccessReviewSection({
  pending,
  resolved,
}: {
  pending: AccessReviewCardModel[];
  resolved: { id: string; setName: string; status: string; resolvedAt?: string; resolutionNote?: string }[];
}) {
  const router = useRouter();
  const [busy, start] = useTransition();

  return (
    <section className="mb-8 space-y-4" aria-labelledby="access-review-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="access-review-heading" className="text-lg font-semibold">
            Access review
          </h2>
          <p className="text-sm text-muted-foreground">
            Built-in sets that could not be auto-migrated. Unresolved items stay visible — they are not marked
            migrated until you decide.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const res = await runAccessReconciliation();
              if (!res.ok) toast.error(res.error);
              else {
                const pendingCount = res.data?.pendingReviews ?? 0;
                toast.success(
                  pendingCount
                    ? `Reconciled — ${pendingCount} item(s) still need review`
                    : "Reconciled — no pending reviews",
                );
                router.refresh();
              }
            })
          }
        >
          Run reconciliation
        </Button>
      </div>

      {!pending.length ? (
        <p className="rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm text-muted-foreground">
          No pending access reviews for this organisation.
        </p>
      ) : (
        <div className="space-y-4">
          {pending.map((item) => (
            <ReviewCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {resolved.length ? (
        <details className="rounded-lg border border-border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium">Recent resolutions ({resolved.length})</summary>
          <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
            {resolved.map((r) => (
              <li key={r.id}>
                <span className="font-medium text-foreground">{r.setName}</span> · {r.status}
                {r.resolvedAt ? ` · ${r.resolvedAt.slice(0, 10)}` : ""}
                {r.resolutionNote ? ` — ${r.resolutionNote}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
