"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink } from "lucide-react";
import { changePlan, openBillingPortal, setCancelAtPeriodEnd } from "@/server/actions/billing";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";

type Mode = "stripe" | "mock" | "unavailable";

export function ChangePlanButton({ planId, planName, direction, mode, warnings }: { planId: string; planName: string; direction: "upgrade" | "downgrade"; mode: Mode; warnings: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = () =>
    new Promise<void>((resolve) =>
      start(async () => {
        const res = await changePlan(planId);
        resolve();
        if (!res.ok) return void toast.error(res.error);
        if (res.data?.url) return void window.location.assign(res.data.url);
        toast.success(`Switched to ${planName} (simulated — no payment taken).`);
        router.refresh();
      }),
    );

  const label = direction === "upgrade" ? `Upgrade to ${planName}` : `Switch to ${planName}`;
  if (mode === "unavailable") {
    return (
      <Button variant="secondary" className="w-full" disabled>
        Billing not configured
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant={direction === "upgrade" ? "primary" : "secondary"} className="w-full" disabled={pending}>
          {label}
        </Button>
      }
      title={label}
      confirmLabel={mode === "stripe" ? "Continue to Stripe" : "Apply simulated change"}
      description={
        <div className="space-y-2">
          {mode === "mock" ? (
            <p>Stripe isn&apos;t configured, so this is a demo-mode simulation. The plan changes immediately and no payment is taken.</p>
          ) : (
            <p>You&apos;ll be taken to Stripe to confirm. The plan only changes after Stripe confirms the subscription.</p>
          )}
          {warnings.length ? (
            <ul className="list-disc space-y-1 pl-5 text-warning-fg">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </div>
      }
      onConfirm={go}
    />
  );
}

export function PortalButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await openBillingPortal();
          if (!res.ok) return void toast.error(res.error);
          window.location.assign(res.data!.url);
        })
      }
    >
      <ExternalLink aria-hidden /> Manage in Stripe
    </Button>
  );
}

export function MockCancelButton({ cancelAtPeriodEnd, periodEnd }: { cancelAtPeriodEnd: boolean; periodEnd: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = (cancel: boolean) =>
    new Promise<void>((resolve) =>
      start(async () => {
        const res = await setCancelAtPeriodEnd(cancel);
        resolve();
        if (!res.ok) return void toast.error(res.error);
        toast.success(cancel ? "Cancellation scheduled (simulated)." : "Cancellation undone.");
        router.refresh();
      }),
    );
  if (cancelAtPeriodEnd) {
    return (
      <Button variant="secondary" disabled={pending} onClick={() => toggle(false)}>
        Keep subscription
      </Button>
    );
  }
  return (
    <ConfirmDialog
      trigger={
        <Button variant="ghost" disabled={pending}>
          Cancel plan
        </Button>
      }
      title="Cancel at the end of this period?"
      description={`Paid features stay available until ${periodEnd}, then the organisation moves to the Free plan. Jobs and candidate data are kept. This is a simulated subscription.`}
      confirmLabel="Schedule cancellation"
      destructive
      onConfirm={() => toggle(true)}
    />
  );
}
