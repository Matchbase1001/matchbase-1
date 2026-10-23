import "server-only";
import { NextResponse } from "next/server";

/** Safe Content-Disposition filename (ASCII fallback + RFC 5987 UTF-8). */
export function contentDisposition(fileName: string, disposition: "inline" | "attachment"): string {
  const fallback = fileName.replace(/[^\w.\- ]+/g, "_").replace(/"/g, "").slice(0, 120) || "document";
  const encoded = encodeURIComponent(fileName).replace(/['()]/g, escape);
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Serve a private document. PDFs default to inline (browser preview); other
 * types and `?download=1` force a download. Sets Content-Length so PDF viewers
 * don't hang on chunked responses.
 */
export function fileResponse(bytes: Buffer | Uint8Array, opts: { mimeType: string; fileName: string; download?: boolean }): NextResponse {
  const pdf = opts.mimeType === "application/pdf";
  const inline = pdf && !opts.download;
  const body = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  // Copy into a plain ArrayBuffer-backed view — NextResponse rejects Node Buffer typings.
  const payload = new Uint8Array(body.byteLength);
  payload.set(body);
  return new NextResponse(payload, {
    headers: {
      "content-type": opts.mimeType,
      "content-length": String(payload.byteLength),
      "content-disposition": contentDisposition(opts.fileName, inline ? "inline" : "attachment"),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      // Allow same-origin iframe preview (global config uses DENY elsewhere).
      "x-frame-options": "SAMEORIGIN",
    },
  });
}
