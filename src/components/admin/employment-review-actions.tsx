"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { reviewEmploymentEvidence } from "@/server/actions/employment-verification";
import { Button } from "@/components/ui/button";

export function EmploymentReviewActions({ candidateId, experienceId }: { candidateId: string; experienceId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const decide = (decision: "documents_reviewed" | "unable_to_verify") =>
    start(async () => {
      const res = await reviewEmploymentEvidence(candidateId, experienceId, decision);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(decision === "documents_reviewed" ? "Marked documents reviewed" : "Marked unable to verify");
      router.refresh();
    });
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" disabled={pending} onClick={() => decide("documents_reviewed")}>
        Documents reviewed
      </Button>
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => decide("unable_to_verify")}>
        Could not verify
      </Button>
    </div>
  );
}
