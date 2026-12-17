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
    <div className="rounded-2xl border border-border bg-surface p-5 shadow-xs sm:p-8">
      <Button type="button" className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        Apply now
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm" title="Create an account" description={`Please create an account to apply to ${jobTitle}.`}>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Discard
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
