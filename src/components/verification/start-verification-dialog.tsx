"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function StartIdentityVerificationButton({
  verified,
  inProgress,
}: {
  verified: boolean;
  inProgress: boolean;
}) {
  const label = verified ? "View identity verification" : inProgress ? "Continue identity verification" : "Start Identity verification";
  return (
    <Button asChild size="lg" className="rounded-xl">
      <Link href="/candidate/verify/identity">
        {label}
        <ArrowRight aria-hidden />
      </Link>
    </Button>
  );
}

export function EmploymentVerificationLink({ verified }: { verified: boolean }) {
  return (
    <Button asChild variant="secondary" size="lg" className="rounded-xl">
      <Link href="/candidate/verify/employment">{verified ? "View employment verification" : "Verify employment"}</Link>
    </Button>
  );
}
