"use client";

import type { ReactNode } from "react";
import { Download, ExternalLink, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DemoNotice } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

export interface ResumeSummary {
  fileName: string;
  details: string;
  /** Where to open the file. Missing for seeded demo records, which have no stored file. */
  href?: string;
  pdf: boolean;
}

/** Opens the applicant's resume from the profile card, next to their name. */
export function ResumeButton({ candidateName, resume, preview }: { candidateName: string; resume: ResumeSummary | null; preview?: ReactNode }) {
  if (!resume) {
    return (
      <Button variant="secondary" disabled title={`${candidateName} hasn't uploaded a resume`}>
        <FileText /> No resume
      </Button>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <FileText /> Resume
        </Button>
      </DialogTrigger>
      <DialogContent title={`${candidateName}'s resume`} description={resume.details} className="max-w-2xl">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{resume.fileName}</span>
            </p>
            {resume.href ? (
              <div className="flex gap-2">
                {resume.pdf ? (
                  <Button asChild size="sm">
                    <a href={resume.href} target="_blank" rel="noopener">
                      <ExternalLink /> Open
                    </a>
                  </Button>
                ) : null}
                <Button asChild size="sm" variant={resume.pdf ? "secondary" : "primary"}>
                  <a href={`${resume.href}?download=1`}>
                    <Download /> Download
                  </a>
                </Button>
              </div>
            ) : null}
          </div>
          {resume.href && !resume.pdf ? <p className="text-[13px] text-muted-foreground">Word documents can&apos;t be shown in the browser. Download it to read it.</p> : null}
          {preview ? (
            <>
              <DemoNotice>Demo record: no file is stored, so this preview is built from the profile they filled in.</DemoNotice>
              <div className="rounded-lg border border-border bg-background p-5">{preview}</div>
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
