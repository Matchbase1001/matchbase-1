"use client";

import { useState, useTransition } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { createWorkspaceInviteLink } from "@/server/actions/workspace-invites";

export function WorkspaceInviteLinkButton({ workplaceId }: { workplaceId: string }) {
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Teams invite link copied.");
    } catch {
      toast.success("Copy the invite link below.");
    }
  };

  return (
    <div className="flex min-w-[16rem] max-w-xl flex-col items-stretch gap-2">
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
            const next = `${window.location.origin}${res.data!.path}`;
            setCopied(false);
            setUrl(next);
            await copy(next);
          })
        }
      >
        <Link2 aria-hidden /> {pending ? "Generating link…" : "Generate invite link"}
      </Button>
      {url ? (
        <div className="flex min-w-0 items-center gap-2">
          <Input readOnly value={url} aria-label="Teams invite link" className="min-w-0 flex-1" onFocus={(event) => event.currentTarget.select()} />
          <Button type="button" variant="secondary" className="h-9 shrink-0" onClick={() => copy(url)}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
