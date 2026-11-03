/**
 * Match a message notification href to a conversation scope token.
 * Opening conversation A must not clear unread for conversation B.
 */
export function messageNotificationMatchesConversation(href: string | undefined, scope: string): boolean {
  const token = scope.trim();
  if (!href || !token) return false;
  // Reject generic path crumbs that would clear every message notification.
  if (token === "messages" || token === "team" || token === "chat") return false;

  let url: URL;
  try {
    url = new URL(href, "https://matchbase.local");
  } catch {
    return false;
  }

  if (url.searchParams.get("conversationId") === token) return true;

  const parts = url.pathname.split("/").filter(Boolean);
  const messagesIdx = parts.indexOf("messages");
  if (messagesIdx >= 0 && parts[messagesIdx + 1] === token) return true;

  // Hiring employer chat lives under /employer/candidates/:appId/chat — conversation
  // id is not always in the path; allow an explicit unique fragment only when the
  // token appears as its own path segment (not a substring of another id).
  if (parts.includes(token)) return true;

  return false;
}
