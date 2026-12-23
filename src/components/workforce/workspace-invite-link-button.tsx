"use client";

import { useState, useTransition } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createWorkspaceInviteLink } from "@/server/actions/workspace-invites";

export function WorkspaceInviteLinkButton({ workplaceId }: { workplaceId: string }) {
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      className="h-10 rounded-xl px-4"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await createWorkspaceInviteLink({ workplaceId, roleTitle: "Team member", message: "" });
          if (!res.ok) {
            toast.error(res.error);
            return;
          }
          const url = `${window.location.origin}${res.data!.path}`;
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            toast.success("Teams invite link copied.");
          } catch {
            toast.success(url);
          }
        })
      }
    >
      <Link2 aria-hidden /> {pending ? "Creating link…" : copied ? "Link copied" : "Copy invite link"}
    </Button>
  );
}
