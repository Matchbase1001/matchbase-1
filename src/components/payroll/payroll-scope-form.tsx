"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { updatePayrollScope } from "@/server/actions/payroll-scope";
import type { PayrollScope } from "@/lib/workforce/manage-workspace";

export function PayrollScopeForm({ scope, canManage }: { scope: PayrollScope; canManage: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<PayrollScope>(scope);
  const [pending, start] = useTransition();

  return (
    <form
      className="rounded-lg border border-[#dfe1e6] bg-white p-4 dark:border-border dark:bg-surface"
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const res = await updatePayrollScope(value);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(value === "workspace" ? "Payroll stays inside each workspace." : "Payroll runs across the company.");
            router.refresh();
          }
        });
      }}
    >
      <h2 className="text-[16px] font-semibold">Payroll scope</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Company-wide keeps one pay run across workspaces. Per workspace keeps people, timesheets, and pay runs inside the selected workspace.
      </p>
      <fieldset className="mt-3 space-y-2" disabled={!canManage || pending}>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="payroll-scope" checked={value === "company"} onChange={() => setValue("company")} />
          <span>
            <span className="font-medium">Company-wide payroll</span>
            <span className="block text-muted-foreground">One pay run for the company, with a workspace filter.</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="payroll-scope" checked={value === "workspace"} onChange={() => setValue("workspace")} />
          <span>
            <span className="font-medium">Payroll per workspace</span>
            <span className="block text-muted-foreground">The selected workspace is the only staff and timesheets in payroll.</span>
          </span>
        </label>
      </fieldset>
      {canManage ? (
        <Button type="submit" size="sm" className="mt-3" disabled={pending || value === scope}>
          {pending ? "Saving…" : "Save payroll scope"}
        </Button>
      ) : null}
    </form>
  );
}
