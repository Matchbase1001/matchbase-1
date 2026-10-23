"use client";

import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Download, ExternalLink, FileText, Loader2 } from "lucide-react";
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

/**
 * Load a private document into a blob URL so the browser can preview / open it.
 * Navigating straight to the auth'd route often triggers a download or a blank
 * PDF viewer; blob URLs avoid that.
 */
function useDocumentBlob(href: string | undefined, enabled: boolean) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || !href) {
      setBlobUrl(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);
    (async () => {
      try {
        const res = await fetch(href, { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) throw new Error(res.status === 404 ? "File not found." : "Couldn't load this file.");
        const buffer = await res.arrayBuffer();
        const mime = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
        const blob = new Blob([buffer], { type: mime });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setBlobUrl(objectUrl);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Couldn't load this file.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [href, enabled]);

  return { blobUrl, error, loading };
}

function downloadBlob(blobUrl: string, fileName: string) {
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function openBlobTab(blobUrl: string) {
  window.open(blobUrl, "_blank", "noopener,noreferrer");
}

/** Opens the applicant's resume from the profile card, next to their name. */
export function ResumeButton({ candidateName, resume, preview }: { candidateName: string; resume: ResumeSummary | null; preview?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { blobUrl, error, loading } = useDocumentBlob(resume?.href, open && Boolean(resume?.href));

  if (!resume) {
    return (
      <Button variant="secondary" disabled title={`${candidateName} hasn't uploaded a resume`}>
        <FileText /> No resume
      </Button>
    );
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">
          <FileText /> Resume
        </Button>
      </DialogTrigger>
      <DialogContent title={`${candidateName}'s resume`} description={resume.details} className="max-w-3xl">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3">
            <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{resume.fileName}</span>
            </p>
            {resume.href ? (
              <div className="flex gap-2">
                {resume.pdf ? (
                  <Button
                    size="sm"
                    disabled={!blobUrl}
                    onClick={() => blobUrl && openBlobTab(blobUrl)}
                  >
                    <ExternalLink /> Open in new tab
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant={resume.pdf ? "secondary" : "primary"}
                  disabled={!blobUrl}
                  onClick={() => blobUrl && downloadBlob(blobUrl, resume.fileName)}
                >
                  <Download /> Download
                </Button>
              </div>
            ) : null}
          </div>
          {resume.href && resume.pdf ? (
            loading ? (
              <div className="flex h-[min(70vh,40rem)] items-center justify-center gap-2 rounded-lg border border-border text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Loading preview…
              </div>
            ) : error ? (
              <p className="rounded-lg border border-border bg-background px-4 py-3 text-sm text-muted-foreground">{error}</p>
            ) : blobUrl ? (
              <iframe
                title={`${candidateName}'s resume`}
                src={blobUrl}
                className="h-[min(70vh,40rem)] w-full rounded-lg border border-border bg-background"
              />
            ) : null
          ) : null}
          {resume.href && !resume.pdf ? (
            <p className="text-[13px] text-muted-foreground">
              {error
                ? error
                : loading
                  ? "Preparing download…"
                  : "Word documents can't be previewed in the browser. Use Download to open the file on your computer."}
            </p>
          ) : null}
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

/** Opens an application document (PDF preview in a new tab, or download for other types). */
export function DocumentOpenLink({ href, fileName, mimeType, className }: { href: string; fileName: string; mimeType: string; className?: string }) {
  const [busy, setBusy] = useState(false);
  const pdf = mimeType === "application/pdf";

  async function onClick(e: MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    // Open the tab synchronously so popup blockers don't swallow the async fetch.
    const tab = pdf ? window.open("about:blank", "_blank") : null;
    try {
      const res = await fetch(href, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error("Couldn't open this file.");
      const buffer = await res.arrayBuffer();
      const mime = (res.headers.get("content-type") ?? mimeType).split(";")[0]!.trim();
      const url = URL.createObjectURL(new Blob([buffer], { type: mime }));
      if (pdf) {
        if (tab) tab.location.href = url;
        else window.open(url, "_blank", "noopener,noreferrer");
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        tab?.close();
        downloadBlob(url, fileName);
        URL.revokeObjectURL(url);
      }
    } catch {
      if (tab) tab.location.href = href;
      else window.location.assign(pdf ? href : `${href}?download=1`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <a href={href} onClick={onClick} className={className} aria-busy={busy || undefined}>
      {fileName}
    </a>
  );
}
