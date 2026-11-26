"use client";

import { useState } from "react";
import { ChevronDown, Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ApplicantContactInfo({ email, phone }: { email: string; phone?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button type="button" variant="secondary" size="sm" aria-expanded={open} aria-controls="applicant-contact" onClick={() => setOpen((value) => !value)}>
        <Phone />
        Contact Info
        <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
      </Button>
      {open ? (
        <div id="applicant-contact" className="mt-2 max-w-sm rounded-lg border border-border bg-surface p-3 text-sm">
          <p className="mb-2 text-xs text-muted-foreground">Shared with your organisation because they applied to this job.</p>
          <p className="flex items-center gap-2">
            <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <a href={`mailto:${email}`} className="min-w-0 break-all text-primary hover:underline">
              {email}
            </a>
          </p>
          {phone ? (
            <p className="mt-1.5 flex items-center gap-2">
              <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <a href={`tel:${phone.replace(/\s/g, "")}`} className="text-primary hover:underline">
                {phone}
              </a>
            </p>
          ) : (
            <p className="mt-1.5 text-muted-foreground">No phone number</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
