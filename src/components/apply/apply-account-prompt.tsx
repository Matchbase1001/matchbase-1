"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";

/** Signed-out apply on a shared job link. Discard stays on the ad. Create account returns here after signup. */
export function ApplyAccountPrompt({ jobTitle, slug }: { jobTitle: string; slug: string }) {
  const [open, setOpen] = useState(false);
  const signup = `/signup?next=${encodeURIComponent(`/apply/${slug}`)}`;

  return (
    <div className="rounded-3xl border border-card-border bg-surface shadow-card p-5 shadow-xs sm:p-8">
      <Button type="button" className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        Apply now
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm" title="Create an account" description={`Create a free Matchbase account to apply to ${jobTitle}. It takes a minute, and you can track your application and book your interview.`}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Discard
            </Button>
            <Button asChild variant="secondary">
              <Link href={`/login?next=${encodeURIComponent(`/apply/${slug}`)}`}>I have an account</Link>
            </Button>
            <Button asChild>
              <Link href={signup}>Create account</Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
