"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { EmploymentInvitationStatus, InvitationDeliveryStatus } from "@/lib/domain/workforce";
import { resendEmploymentInvitation, withdrawEmploymentInvitation } from "@/server/actions/employment-invitations";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export type InvitationStatusProp = {
  id: string;
  status: EmploymentInvitationStatus;
  roleTitle: string;
  deliveryStatus?: InvitationDeliveryStatus;
  deliveryError?: string;
  lastDeliveryAttemptAt?: string;
  inviteLink?: string;
};

function lifecycleLabel(status: EmploymentInvitationStatus): string {
  if (status === "withdrawn") return "Revoked";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function lifecycleTone(status: EmploymentInvitationStatus): "warning" | "positive" | "neutral" | "danger" | "outline" {
  switch (status) {
    case "pending":
      return "warning";
    case "accepted":
      return "positive";
    case "expired":
    case "declined":
      return "neutral";
    case "withdrawn":
      return "danger";
    default:
      return "outline";
  }
}

function deliveryLabel(d?: InvitationDeliveryStatus): string | null {
  if (!d) return null;
  switch (d) {
    case "not_configured":
      return "Email not configured — share link";
    case "queued":
      return "Email queued";
    case "accepted_by_provider":
      return "Email accepted by provider";
    case "failed":
      return "Email delivery failed";
    default:
      return null;
  }
}

export function EmploymentInvitationStatusChip({ invitation }: { invitation: InvitationStatusProp }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const delivery = deliveryLabel(invitation.deliveryStatus);
  const failedDelivery = invitation.deliveryStatus === "failed";

  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="employment-invitation-status">
      <Badge tone={failedDelivery ? "danger" : lifecycleTone(invitation.status)}>
        {failedDelivery && invitation.status === "pending" ? "Failed delivery" : lifecycleLabel(invitation.status)}
        {" · "}
        {invitation.roleTitle}
      </Badge>
      {delivery ? <span className="text-[11px] text-muted-foreground">{delivery}</span> : null}
      {invitation.status === "pending" ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await resendEmploymentInvitation(invitation.id);
                if (!res.ok) {
                  toast.error(res.error);
                  return;
                }
                if (res.data!.emailed) {
                  toast.success("Invitation resent via email provider.");
                } else {
                  const link = res.data!.inviteLink ?? invitation.inviteLink;
                  if (link && typeof navigator !== "undefined" && navigator.clipboard) {
                    await navigator.clipboard.writeText(
                      link.startsWith("http") ? link : `${window.location.origin}${link}`,
                    );
                    toast.success("Email isn’t configured — invitation link copied. Nothing was emailed.");
                  } else {
                    toast.success("Email isn’t configured. Share the invitation link from the candidate’s inbox path.");
                  }
                }
                router.refresh();
              })
            }
          >
            Resend
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await withdrawEmploymentInvitation(invitation.id);
                if (!res.ok) {
                  toast.error(res.error);
                  return;
                }
                toast.success("Invitation revoked.");
                router.refresh();
              })
            }
          >
            Revoke
          </Button>
        </>
      ) : null}
    </div>
  );
}
