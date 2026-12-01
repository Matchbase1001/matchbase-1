"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markEmployeeActive } from "@/server/actions/workforce";

/** Sets an onboarding or pending People card to active. */
export function MakeEmployeeActiveButton({
  employeeId,
  employeeName,
  size = "sm",
}: {
  employeeId: string;
  employeeName: string;
  size?: "xs" | "sm";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <Button
      type="button"
      size={size}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await markEmployeeActive(employeeId);
          if (res.ok) {
            toast.success(`${employeeName} is now active.`);
            router.refresh();
          } else toast.error(res.error);
        })
      }
    >
      {pending ? "Updating…" : "Make active"}
    </Button>
  );
}
