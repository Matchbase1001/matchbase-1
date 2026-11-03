"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { submitSandboxStp } from "@/server/actions/payroll-sandbox";

/** Sandbox STP controls — first submit may reject; correction resubmit can accept. */
export function StpSandboxActions({
  payRunId,
  latestStatus,
  latestProviderRef,
}: {
  payRunId: string;
  latestStatus?: string;
  latestProviderRef?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  if (latestStatus === "accepted" || latestStatus === "correction_accepted") {
    return (
      <span className="text-[13px] text-[#6b7785]">Sandbox complete (not ATO-lodged)</span>
    );
  }

  if (latestStatus === "rejected" && latestProviderRef) {
    return (
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await submitSandboxStp({
              payRunId,
              confirmSandbox: true,
              correctsProviderRef: latestProviderRef,
              simulate: "accept",
            });
            if (res.ok) {
              toast.success(res.data?.label ?? "STP correction accepted (sandbox demo)");
              router.refresh();
            } else toast.error(res.error);
          })
        }
      >
        {pending ? "Correcting…" : "Resubmit correction (sandbox)"}
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await submitSandboxStp({
            payRunId,
            confirmSandbox: true,
            simulate: "reject",
          });
          if (res.ok) {
            toast.message(res.data?.label ?? "STP sandbox response", {
              description: res.data?.status === "rejected" ? "Correction required before acceptance." : undefined,
            });
            router.refresh();
          } else toast.error(res.error);
        })
      }
    >
      {pending ? "Submitting…" : "Submit STP (sandbox)"}
    </Button>
  );
}
