"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { decideOrganisationAccess } from "@/server/actions/business-verification";
import { ACCESS_ROLES } from "@/lib/verification/business";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";

const ROLE_LABEL = { admin: "Administrator", recruiter: "Recruiter", hiring_manager: "Hiring manager" } as const;

export function AccessRequestList({
  requests,
}: {
  requests: { id: string; legalName: string; workEmail: string; relationship: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<(typeof ACCESS_ROLES)[number]>("recruiter");

  if (requests.length === 0) return null;

  return (
    <section className="mt-8 max-w-xl">
      <h2 className="text-sm font-semibold">Access requests</h2>
      <p className="mt-1 text-sm text-muted-foreground">Approving adds a member. It does not make them the owner or create another organisation.</p>
      <ul className="mt-3 space-y-3">
        {requests.map((request) => (
          <li key={request.id} className="rounded-lg border border-border p-4 text-sm">
            <p className="font-medium">{request.legalName}</p>
            <p className="text-muted-foreground">{request.workEmail} · {request.relationship.replaceAll("_", " ")}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Select aria-label="Role if approved" value={role} onChange={(event) => setRole(event.target.value as (typeof ACCESS_ROLES)[number])}>
                {ACCESS_ROLES.map((item) => (
                  <option key={item} value={item}>{ROLE_LABEL[item]}</option>
                ))}
              </Select>
              <Button
                type="button"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await decideOrganisationAccess(request.id, "approved", role);
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    router.refresh();
                  })
                }
              >
                Approve
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await decideOrganisationAccess(request.id, "rejected", role);
                    if (!res.ok) {
                      setError(res.error);
                      return;
                    }
                    router.refresh();
                  })
                }
              >
                Reject
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error ? <p className="mt-2 text-sm text-danger-fg">{error}</p> : null}
    </section>
  );
}
