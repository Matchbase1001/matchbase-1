"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { confirmEmployment } from "@/server/actions/employment-verification";
import { Button } from "@/components/ui/button";

export function ConfirmEmployment({
  candidateId,
  roles,
}: {
  candidateId: string;
  roles: { id: string; title: string; employer: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (roles.length === 0) return null;

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <h2 className="text-sm font-semibold">Confirm employment</h2>
      <p className="mt-1 text-sm text-muted-foreground">You can confirm a role already recorded at your organisation. This does not change their profile text.</p>
      <ul className="mt-4 space-y-4">
        {roles.map((role) => (
          <li key={role.id} className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">
              {role.title} · {role.employer}
            </p>
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await confirmEmployment(candidateId, role.id);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  toast.success("Employment confirmed");
                  router.refresh();
                })
              }
            >
              Confirm this role
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
