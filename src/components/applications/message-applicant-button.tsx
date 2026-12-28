"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { prepareApplicantChat } from "@/server/actions/chat";
import { OPEN_HIRING_CHAT_EVENT } from "@/lib/chat/messaging-dock";
import { Button } from "@/components/ui/button";

/** Opens the floating hiring chat for this applicant, with their name already in the draft. */
export function MessageApplicantButton({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await prepareApplicantChat(applicationId);
          if (!res.ok || !res.data) {
            toast.error(res.ok ? "Could not open that chat." : res.error);
            return;
          }
          window.dispatchEvent(
            new CustomEvent(OPEN_HIRING_CHAT_EVENT, {
              detail: { conversationId: res.data.conversationId, draft: res.data.draft },
            }),
          );
          router.refresh();
        })
      }
    >
      <MessageCircle /> {pending ? "Opening…" : "Message applicant"}
    </Button>
  );
}
