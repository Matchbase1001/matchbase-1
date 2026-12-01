"use client";

import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

export type VerificationCheck = {
  href: string;
  title: string;
  detail: string;
  status: string;
  tone: "positive" | "outline" | "intelligence" | "neutral" | "warning";
};

export function StartVerificationDialog({ checks }: { checks: VerificationCheck[] }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="h-11 rounded-xl px-5">
          Start verification
          <ArrowRight aria-hidden />
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Start verification"
        description="Each check is separate. A result applies to that record only, and it does not rate how you will perform."
      >
        <ul className="-mx-5 divide-y divide-border">
          {checks.map((check) => (
            <li key={check.href}>
              <Link href={check.href} className="flex items-start gap-3 px-5 py-3 text-left hover:bg-surface-subtle">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-navy">{check.title}</span>
                    <Badge tone={check.tone}>{check.status}</Badge>
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">{check.detail}</span>
                </span>
                <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
