"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { createStaffingPlan, deleteWorkforceScenario } from "@/server/actions/workforce";
import { Button } from "@/components/ui/button";

export function CreatePlanButton({ jobId, label = "Create staffing plan" }: { jobId: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await createStaffingPlan(jobId);
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          toast.success("Staffing plan created from the job's shift requirements. Review the shifts and budget.");
          router.push(`/employer/workforce?plan=${res.data!.planId}`);
        })
      }
    >
      <Plus /> {pending ? "Creating…" : label}
    </Button>
  );
}

export function DeleteOptionButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={pending}
      aria-label={`Delete saved option ${name}`}
      onClick={() =>
        start(async () => {
          const res = await deleteWorkforceScenario(id);
          if (!res.ok) toast.error(res.error);
          else router.refresh();
        })
      }
    >
      <Trash2 />
    </Button>
  );
}
