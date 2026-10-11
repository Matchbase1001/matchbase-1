import "server-only";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { env } from "@/config/env";
import { newId } from "@/server/util/ids";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED = {
  "application/pdf": { ext: "pdf", magic: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", magic: [0x50, 0x4b, 0x03, 0x04] }, // zip
} as const;

export class UploadError extends Error {}

function root() {
  return path.join(env.DEMO_DATA_DIR ?? path.join(process.cwd(), ".data"), "uploads");
}

/**
 * Private document storage. In demo mode files live on local disk outside the
 * public directory; in Supabase mode this maps to a private Storage bucket.
 * Files are only served through access-checked routes, never by public URL.
 */
export async function storeDocument(file: File, scope: { orgId: string }): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; fileName: string }> {
  if (file.size === 0) throw new UploadError("The uploaded file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("Files must be 5 MB or smaller.");
  const spec = ALLOWED[file.type as keyof typeof ALLOWED];
  if (!spec) throw new UploadError("Upload a PDF or DOCX file.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!spec.magic.every((b, i) => bytes[i] === b)) throw new UploadError("The file content doesn't match its type.");
  const storageKey = `${scope.orgId}/${newId("doc")}.${spec.ext}`;
  const full = path.join(root(), storageKey);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, bytes);
  const fileName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || `document.${spec.ext}`;
  return { storageKey, mimeType: file.type, sizeBytes: file.size, fileName };
}

/** Returns file bytes for an access-checked download, or null if the object isn't stored locally (e.g. seeded demo documents). */
export function readDocument(storageKey: string): Buffer | null {
  if (!/^[\w-]+\/[\w-]+\.(pdf|docx)$/.test(storageKey)) return null;
  const full = path.join(root(), storageKey);
  return existsSync(full) ? readFileSync(full) : null;
}
