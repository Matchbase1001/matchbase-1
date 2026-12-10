"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { moveEmployeeToCurrent } from "@/server/actions/workforce";

/** Moves an onboarding employee to Current (reviews checklist + synthetic agreement in demo). */
export function MoveToCurrentButton({
  employeeId,
  employeeName,
  variant = "banner",
}: {
  employeeId: string;
  employeeName: string;
  variant?: "banner" | "compact";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function move() {
    start(async () => {
      const res = await moveEmployeeToCurrent(employeeId);
      if (res.ok) {
        toast.success(`${employeeName} is now on Current employees.`);
        router.push("/employer/payroll/employees?tab=current");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={move}
        className="whitespace-nowrap rounded-md bg-[#0052cc] px-2.5 py-1.5 text-[13px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-60 dark:bg-primary"
      >
        {pending ? "Moving…" : "Move to Current"}
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-[#ffe380] bg-[#fffae6] px-4 py-3 dark:border-warning-fg/40 dark:bg-warning-bg">
      <p className="text-[14px] font-semibold text-[#172b4d] dark:text-foreground">Onboarding in progress</p>
      <p className="mt-1 text-[13px] text-[#6b7785]">
        Move {employeeName.split(" ")[0]} to Current when you&apos;re ready. This reviews onboarding tasks and records a
        synthetic demo agreement (not legal advice).
      </p>
      <button
        type="button"
        disabled={pending}
        onClick={move}
        className="mt-3 h-9 rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-60 dark:bg-primary"
      >
        {pending ? "Moving…" : "Move to Current"}
      </button>
    </div>
  );
}
