import "server-only";
import { dataMode } from "@/server/db";
import {
  copyChatFile,
  deleteStoredDocument,
  readDocument,
  storeChatUpload,
  UploadError,
} from "@/server/services/storage";

/** Private Storage bucket from migration 0012. Live project apply = Bucket B. */
export const CHAT_ATTACHMENTS_BUCKET = "chat-attachments";

const FILE_KEY = /^[\w-]+\/[\w-]+\.(pdf|docx|txt|csv|jpg|png|webp)$/;

/** Org-scoped folder so keys never collide across organisations. */
export function chatAttachmentFolderId(orgId: string, conversationId: string): string {
  return `${orgId}_${conversationId}`;
}

/**
 * After findChatAttachment authz, confirm the key belongs to this conversation.
 * Keys are `{orgId}_{conversationId}/{fileId}.{ext}` (demo + supabase).
 */
export function chatAttachmentBelongsToConversation(storageKey: string, conversationId: string): boolean {
  if (!FILE_KEY.test(storageKey) || !conversationId) return false;
  const folder = storageKey.slice(0, storageKey.indexOf("/"));
  return folder === conversationId || folder.endsWith(`_${conversationId}`);
}

export async function storeAuthorizedChatUpload(
  file: File,
  folderId: string,
): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; fileName: string; kind: "image" | "file" }> {
  if (dataMode() === "demo") {
    return storeChatUpload(file, folderId);
  }
  // Validate + encode via the same local helper, then promote bytes off ephemeral disk.
  const saved = await storeChatUpload(file, folderId);
  const bytes = readDocument(saved.storageKey);
  if (!bytes) {
    deleteStoredDocument(saved.storageKey);
    throw new UploadError("That upload could not be stored.");
  }
  try {
    await persistChatBytes(saved.storageKey, saved.mimeType, bytes);
  } catch (err) {
    deleteStoredDocument(saved.storageKey);
    throw err instanceof UploadError ? err : new UploadError("That upload could not be stored.");
  }
  // Local copy is only a staging scratch in supabase mode.
  deleteStoredDocument(saved.storageKey);
  return saved;
}

export async function readChatAttachmentBytes(storageKey: string): Promise<Buffer | null> {
  if (!FILE_KEY.test(storageKey)) return null;
  if (dataMode() === "demo") return readDocument(storageKey);

  const local = readDocument(storageKey);
  if (local) return local;

  const fromStorage = await tryDownloadFromBucket(storageKey);
  if (fromStorage) return fromStorage;

  return readFromDbFallback(storageKey);
}

export async function deleteChatAttachment(storageKey: string): Promise<void> {
  if (!FILE_KEY.test(storageKey)) return;
  deleteStoredDocument(storageKey);
  if (dataMode() === "demo") return;

  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    await sb.storage.from(CHAT_ATTACHMENTS_BUCKET).remove([storageKey]);
    await sb.from("chat_attachment_objects").delete().eq("storage_key", storageKey);
  } catch {
    /* best-effort cleanup after unsend / failed send */
  }
}

export async function copyAuthorizedChatFile(
  fromKey: string,
  folderId: string,
): Promise<{ storageKey: string } | null> {
  if (dataMode() === "demo") return copyChatFile(fromKey, folderId);

  const bytes = await readChatAttachmentBytes(fromKey);
  if (!bytes || !FILE_KEY.test(fromKey) || !/^[\w-]+$/.test(folderId)) return null;
  const ext = fromKey.slice(fromKey.lastIndexOf(".") + 1);
  const { newId } = await import("@/server/util/ids");
  const storageKey = `${folderId}/${newId("file")}.${ext}`;
  if (!FILE_KEY.test(storageKey)) return null;
  const mime = mimeFromExt(ext);
  await persistChatBytes(storageKey, mime, bytes);
  return { storageKey };
}

async function persistChatBytes(storageKey: string, mimeType: string, bytes: Buffer | Uint8Array): Promise<void> {
  const payload = bytes instanceof Buffer ? bytes : Buffer.from(bytes);
  const uploaded = await tryUploadToBucket(storageKey, mimeType, payload);
  if (uploaded) return;
  await writeDbFallback(storageKey, mimeType, payload);
}

async function tryUploadToBucket(storageKey: string, mimeType: string, bytes: Buffer): Promise<boolean> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    const { error } = await sb.storage.from(CHAT_ATTACHMENTS_BUCKET).upload(storageKey, bytes, {
      contentType: mimeType,
      upsert: false,
    });
    if (!error) return true;
    // Missing bucket / Storage not applied live → Bucket B; fall through to DB.
    if (/bucket|not found|404/i.test(error.message)) return false;
    // Duplicate on retry: treat as success.
    if (/already exists|duplicate|409/i.test(error.message)) return true;
    return false;
  } catch {
    return false;
  }
}

async function tryDownloadFromBucket(storageKey: string): Promise<Buffer | null> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    const { data, error } = await sb.storage.from(CHAT_ATTACHMENTS_BUCKET).download(storageKey);
    if (error || !data) return null;
    const ab = await data.arrayBuffer();
    return Buffer.from(ab);
  } catch {
    return null;
  }
}

async function writeDbFallback(storageKey: string, mimeType: string, bytes: Buffer): Promise<void> {
  const { serviceClient } = await import("@/server/supabase/clients");
  const sb = serviceClient();
  const { error } = await sb.from("chat_attachment_objects").upsert(
    {
      storage_key: storageKey,
      mime_type: mimeType,
      size_bytes: bytes.byteLength,
      content_base64: bytes.toString("base64"),
    },
    { onConflict: "storage_key" },
  );
  if (error) {
    throw new UploadError(
      `Chat attachment storage is unavailable (${error.message}). Apply migration 20261104000012 and configure the chat-attachments bucket (Bucket B), or ensure the DB fallback table is reachable.`,
    );
  }
}

async function readFromDbFallback(storageKey: string): Promise<Buffer | null> {
  try {
    const { serviceClient } = await import("@/server/supabase/clients");
    const sb = serviceClient();
    const { data, error } = await sb
      .from("chat_attachment_objects")
      .select("content_base64")
      .eq("storage_key", storageKey)
      .maybeSingle();
    if (error || typeof data?.content_base64 !== "string") return null;
    return Buffer.from(data.content_base64, "base64");
  } catch {
    return null;
  }
}

function mimeFromExt(ext: string): string {
  switch (ext) {
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "jpg":
      return "image/jpeg";
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "csv":
      return "text/csv";
    default:
      return "text/plain";
  }
}

export { UploadError, FILE_KEY as CHAT_ATTACHMENT_KEY };
