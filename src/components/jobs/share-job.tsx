"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { QrCode, Share2 } from "lucide-react";
import { toast } from "sonner";
import { applicationLinkQr } from "@/server/actions/jobs";
import { publicApplicationPath, publicApplicationUrl } from "@/lib/jobs/public-link";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";

/** Copy, QR, preview, and applications for a job that already has a public link. */
export function JobShareActions({ jobId, slug }: { jobId: string; slug: string }) {
  const url = publicApplicationUrl(slug);
  const [qr, setQr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-3">
      <code className="block rounded-md bg-surface-subtle px-3 py-2 text-xs break-all">{url}</code>
      <div className="flex flex-wrap gap-2">
        <CopyButton value={url} label="Copy Application Link" />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await applicationLinkQr(jobId);
              if (!res.ok) {
                toast.error(res.error);
                return;
              }
              setQr(res.data!.dataUrl);
            })
          }
        >
          <QrCode /> {qr ? "QR code ready" : "Generate QR Code"}
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link href={publicApplicationPath(slug)} target="_blank">
            Preview Job
          </Link>
        </Button>
        <Button asChild variant="secondary" size="sm">
          <Link href={`/employer/jobs/${jobId}/applications`}>View Applications</Link>
        </Button>
      </div>
      {qr ? (
        <div className="space-y-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code for the public application link" width={200} height={200} className="rounded-lg border border-border" />
          <a href={qr} download={`${slug}-qr.png`} className="block text-[13px] text-primary hover:underline">
            Download QR code
          </a>
        </div>
      ) : null}
    </div>
  );
}

export function ShareJobButton({ jobId, slug }: { jobId: string; slug: string }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Share2 /> Share Job
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg" title="Share Job" description="This link was created when the job was published. Candidates open the job, then sign in or create an account to apply.">
        <JobShareActions jobId={jobId} slug={slug} />
      </DialogContent>
    </Dialog>
  );
}
