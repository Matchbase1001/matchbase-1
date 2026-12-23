import "server-only";
import type { Candidate } from "@/lib/domain/types";
import { readStoredFile } from "@/server/services/storage";

export interface ResumeFileText {
  fileName: string;
  mimeType: string;
  text: string;
}

/** Reads the signed-in candidate's uploaded resume and extracts text for Premium AI. */
export async function readCandidateResumeText(candidate: Candidate): Promise<ResumeFileText | null> {
  const doc = candidate.resume;
  if (!doc || !doc.storageKey.startsWith(`${candidate.id}/`)) return null;
  const bytes = await readStoredFile(doc.storageKey);
  if (!bytes) return null;
  const text = await extractResumeText(bytes, doc.mimeType);
  return { fileName: doc.fileName, mimeType: doc.mimeType, text };
}

export async function extractResumeText(bytes: Buffer, mimeType: string): Promise<string> {
  if (mimeType === "application/pdf") return extractPdfText(bytes);
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return extractDocxText(bytes);
  return "";
}

async function extractPdfText(bytes: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const result = await extractText(pdf, { mergePages: true });
  return clean(Array.isArray(result.text) ? result.text.join("\n") : String(result.text ?? ""));
}

async function extractDocxText(bytes: Buffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: bytes });
  return clean(result.value ?? "");
}

function clean(value: string): string {
  return value.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20000);
}
