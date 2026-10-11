"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, HelpCircle, X } from "lucide-react";
import { requestAccountDeletion, respondToInvitation, setOrganisationHidden, withdrawApplication } from "@/server/actions/candidate";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { brand } from "@/config/brand";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const exec = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error ?? "Something went wrong.");
        return;
      }
      toast.success(success);
      after?.();
      router.refresh();
    });
  return { pending, exec };
}

export function WithdrawButton({ applicationId, jobTitle }: { applicationId: string; jobTitle: string }) {
  const { pending, exec } = useAction();
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" size="sm" disabled={pending}>
          Withdraw
        </Button>
      }
      title="Withdraw this application?"
      description={`The employer will be told you've withdrawn from ${jobTitle}. Any open questions will be cancelled. This can't be undone.`}
      confirmLabel="Withdraw"
      destructive
      onConfirm={() => exec(() => withdrawApplication(applicationId), "Application withdrawn")}
    />
  );
}

export function InvitationActions({ invitationId, jobId, orgName }: { invitationId: string; jobId: string; orgName: string }) {
  const { pending, exec } = useAction();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="sm">
        <Link href={`/candidate/jobs/${jobId}`}>
          <Check /> Review & apply
        </Link>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button variant="secondary" size="sm" disabled={pending}>
            <HelpCircle /> Ask a question
          </Button>
        </DialogTrigger>
        <DialogContent title={`Ask ${orgName} a question`} description={`They'll see your message in ${brand.name}. Your contact details stay private until you apply.`}>
          <label htmlFor={`inv-${invitationId}`} className="sr-only">
            Your question
          </label>
          <Textarea id={`inv-${invitationId}`} rows={4} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Is there flexibility on weekend shifts?" />
          <div className="mt-4 flex justify-end">
            <Button
              disabled={pending || message.trim().length < 5}
              onClick={() =>
                exec(
                  () => respondToInvitation(invitationId, "info_requested", message),
                  "Question sent",
                  () => setOpen(false),
                )
              }
            >
              Send question
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        trigger={
          <Button variant="ghost" size="sm" disabled={pending}>
            <X /> Decline
          </Button>
        }
        title="Decline this invitation?"
        description={`${orgName} will see that you declined. Your profile details are not shared.`}
        confirmLabel="Decline"
        onConfirm={() => exec(() => respondToInvitation(invitationId, "declined"), "Invitation declined")}
      />
    </div>
  );
}

export function HideOrgButton({ orgId, hidden, orgName }: { orgId: string; hidden: boolean; orgName: string }) {
  const { pending, exec } = useAction();
  return (
    <Button
      variant={hidden ? "secondary" : "ghost"}
      size="sm"
      disabled={pending}
      onClick={() => exec(() => setOrganisationHidden(orgId, !hidden), hidden ? `${orgName} can find you again` : `Hidden from ${orgName}`)}
    >
      {hidden ? "Unhide" : "Hide from this employer"}
    </Button>
  );
}

export function DeletionRequestButton({ pendingRequest }: { pendingRequest: boolean }) {
  const { pending, exec } = useAction();
  if (pendingRequest) return <p className="text-sm text-warning-fg">Deletion requested. Your profile is hidden from employers while the request is processed.</p>;
  return (
    <ConfirmDialog
      trigger={
        <Button variant="danger" disabled={pending}>
          Request account deletion
        </Button>
      }
      title="Request deletion of your account?"
      description="Your marketplace profile is hidden immediately. Employers you applied to may keep application records they're legally required to retain. In this demo environment the request is recorded but not processed automatically."
      confirmLabel="Request deletion"
      destructive
      onConfirm={() => exec(() => requestAccountDeletion(), "Deletion request recorded")}
    />
  );
}
