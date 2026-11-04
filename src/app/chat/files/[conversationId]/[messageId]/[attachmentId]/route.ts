import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/auth/session";
import { findChatAttachment } from "@/server/services/chat-files";
import {
  chatAttachmentBelongsToConversation,
  readChatAttachmentBytes,
} from "@/server/services/chat-attachments";

const missing = () => new NextResponse("Not found", { status: 404 });

/** A photo or file from a chat the signed-in person is allowed to open. */
export async function GET(_req: Request, { params }: { params: Promise<{ conversationId: string; messageId: string; attachmentId: string }> }) {
  const session = await getSessionUser();
  if (!session) return new NextResponse("Sign in required.", { status: 401 });
  const { conversationId, messageId, attachmentId } = await params;
  const file = await findChatAttachment(session.user, conversationId, messageId, attachmentId);
  if (!file || !chatAttachmentBelongsToConversation(file.storageKey, conversationId)) return missing();
  const bytes = await readChatAttachmentBytes(file.storageKey);
  if (!bytes) return missing();
  const disposition = file.kind === "image" ? "inline" : `attachment; filename="${file.fileName.replace(/"/g, "")}"`;
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": file.mimeType,
      "content-disposition": disposition,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
