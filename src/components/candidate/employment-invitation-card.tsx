"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/misc";
import { respondEmploymentInvitation } from "@/server/actions/employment-invitations";

export interface EmploymentInvitationProp {
  id: string;
  companyName: string;
  roleTitle: string;
  jobTitle?: string;
  employmentTypesLabel?: string;
  message: string;
  createdAtLabel: string;
  expiresAtLabel: string;
  status: "pending" | "accepted" | "declined" | "expired" | "withdrawn";
}

/** A hiring invitation is not a normal message: it invites the candidate to
 *  JOIN the company. Nothing is granted until they accept here. */
export function EmploymentInvitationCard({ inv }: { inv: EmploymentInvitationProp }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirmDecline, setConfirmDecline] = useState(false);
  const statusTone = inv.status === "accepted" ? "positive" as const : inv.status === "pending" ? "warning" as const : "neutral" as const;

  return (
    <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
      <div className="flex items-start gap-3">
        <Avatar name={inv.companyName} className="size-10" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{inv.companyName}</p>
            <Badge tone={statusTone}>{inv.status === "pending" ? "Hiring invitation" : `Invitation ${inv.status}`}</Badge>
          </div>
          <p className="text-sm">
            {inv.companyName} is inviting you to join as <strong>{inv.roleTitle}</strong>
            {inv.jobTitle ? <> · for {inv.jobTitle}</> : null}
            {inv.employmentTypesLabel ? <> · {inv.employmentTypesLabel}</> : null}
          </p>
          {inv.message ? <p className="mt-1 text-sm text-muted-foreground">&ldquo;{inv.message}&rdquo;</p> : null}
          <p className="mt-1 text-xs text-muted-foreground">Received {inv.createdAtLabel}{inv.status === "pending" ? <> · expires {inv.expiresAtLabel}</> : null}</p>
          {inv.status === "pending" ? (
            confirmDecline ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm">Decline this invitation? You can keep searching and applying as usual.</span>
                <Button size="sm" variant="danger" disabled={pending} onClick={() => start(async () => {
                  const res = await respondEmploymentInvitation(inv.id, false);
                  if (res.ok) { toast.success("Invitation declined."); router.refresh(); } else toast.error(res.error);
                })}>Decline invitation</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDecline(false)}>Keep</Button>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={pending} onClick={() => start(async () => {
                  const res = await respondEmploymentInvitation(inv.id, true);
                  if (res.ok) { toast.success(`Welcome to ${inv.companyName}! Your My Job workplace is ready.`); router.push("/candidate/employee"); } else toast.error(res.error);
                })}>{pending ? "Working…" : "Accept invitation"}</Button>
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => setConfirmDecline(true)}>Decline</Button>
              </div>
            )
          ) : inv.status === "accepted" ? (
            <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => router.push("/candidate/employee")}>Open My Job</Button></div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
