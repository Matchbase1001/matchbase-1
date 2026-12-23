"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Field } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { sendEmploymentInvitation } from "@/server/actions/employment-invitations";
import { EmploymentInvitationStatusChip, type InvitationStatusProp } from "@/components/workforce/employment-invitation-status";

export interface ExistingInvitationProp {
  id: string;
  status: "pending" | "accepted" | "declined" | "expired" | "withdrawn";
  roleTitle: string;
  deliveryStatus?: InvitationStatusProp["deliveryStatus"];
  deliveryError?: string;
  lastDeliveryAttemptAt?: string;
}

/**
 * "Invite to [Company]" — invites the candidate to JOIN the company. This is
 * not an invite to apply: nothing is granted until the candidate explicitly
 * accepts a still-valid invitation.
 */
export function InviteToCompany({
  candidateId,
  candidateName,
  companyName,
  jobs,
  existing,
  workplaces = [],
  selectedWorkplaceId,
}: {
  candidateId: string;
  candidateName: string;
  companyName: string;
  jobs: { id: string; title: string }[];
  existing?: ExistingInvitationProp | null;
  workplaces?: { id: string; label: string }[];
  selectedWorkplaceId?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [jobId, setJobId] = useState("");
  const [workplaceId, setWorkplaceId] = useState(selectedWorkplaceId || workplaces[0]?.id || "");
  const [roleTitle, setRoleTitle] = useState("");
  const [message, setMessage] = useState("");
  const [includeExpiry, setIncludeExpiry] = useState(false);
  const [days, setDays] = useState(14);

  if (existing?.status === "pending") {
    return (
      <EmploymentInvitationStatusChip
        invitation={{
          id: existing.id,
          status: existing.status,
          roleTitle: existing.roleTitle,
          deliveryStatus: existing.deliveryStatus,
          deliveryError: existing.deliveryError,
          lastDeliveryAttemptAt: existing.lastDeliveryAttemptAt,
        }}
      />
    );
  }
  if (existing?.status === "accepted") {
    return (
      <span className="rounded-full bg-positive-bg px-2 py-0.5 text-[11px] font-medium text-positive-fg">
        Joined {companyName} · {existing.roleTitle}
      </span>
    );
  }

  if (!workplaces.length) {
    return (
      <p className="text-sm text-muted-foreground">
        Create a workspace before inviting a successful applicant to your team.
      </p>
    );
  }

  if (!open) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Invite to {companyName}
      </Button>
    );
  }
  return (
    <form
      className="grid w-full max-w-md gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await sendEmploymentInvitation({
            candidateId,
            jobId: jobId || undefined,
            workplaceId,
            roleTitle: roleTitle || jobs.find((j) => j.id === jobId)?.title || "Team member",
            message,
            expiresInDays: includeExpiry ? days : null,
          });
          if (res.ok) {
            if (res.data!.emailed) {
              toast.success(`Invitation emailed to ${candidateName}. They choose whether to accept — nothing is granted yet.`);
            } else if (res.data!.inviteLink) {
              const link = res.data!.inviteLink.startsWith("http")
                ? res.data!.inviteLink
                : `${window.location.origin}${res.data!.inviteLink}`;
              try {
                await navigator.clipboard.writeText(link);
              } catch {
                /* ignore */
              }
              toast.success(
                `Invitation created for ${candidateName}. Email isn’t configured — link copied. Nothing was emailed.`,
              );
            } else {
              toast.success(`Invitation created for ${candidateName}. Email isn’t configured — share via Matchbase inbox.`);
            }
            setOpen(false);
            router.refresh();
          } else toast.error(res.error);
        });
      }}
    >
      <p className="text-sm font-medium">Invite to {companyName}</p>
      {workplaces.length > 1 ? (
        <Field label="Workspace" htmlFor="inv-workspace" required>
          <select
            id="inv-workspace"
            className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
            value={workplaceId}
            onChange={(e) => setWorkplaceId(e.target.value)}
            required
          >
            {workplaces.map((workplace) => (
              <option key={workplace.id} value={workplace.id}>
                {workplace.label}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p className="text-xs text-muted-foreground">Joins {workplaces[0]?.label}.</p>
      )}
      <Field label="Position (optional job)" htmlFor="inv-job">
        <select
          id="inv-job"
          className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
          value={jobId}
          onChange={(e) => {
            setJobId(e.target.value);
            const j = jobs.find((x) => x.id === e.target.value);
            if (j) setRoleTitle(j.title);
          }}
        >
          <option value="">No specific vacancy</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Role title" htmlFor="inv-role" required>
        <Input id="inv-role" required value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} placeholder="Retail Team Member" />
      </Field>
      <Field label="Message" htmlFor="inv-msg">
        <Input id="inv-msg" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="We'd love you on the team…" maxLength={1000} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          className="mt-0.5"
          checked={includeExpiry}
          onCheckedChange={(c) => {
            const on = c === true;
            setIncludeExpiry(on);
            if (on && (!days || days < 1)) setDays(14);
          }}
        />
        <span>
          <span className="font-medium">Set an expiry</span>
          <span className="block text-xs text-muted-foreground">Optional. Tick if this invitation should expire after a number of days.</span>
        </span>
      </label>
      {includeExpiry ? (
        <Field label="Expires in (days)" htmlFor="inv-days" required className="max-w-xs">
          <Input
            id="inv-days"
            type="number"
            min={1}
            max={60}
            required
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        </Field>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Goes to {candidateName}&rsquo;s Matchbase inbox as a hiring invitation — separate from ordinary messages. Access to My Job starts only if they accept.
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Sending…" : "Send invitation"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
