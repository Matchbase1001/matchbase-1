"use client";

import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { invitePoolToJob } from "@/server/actions/marketplace";

/** One tap: invite everyone in this pool to a job (e.g. your next pop-up). */
export function InvitePool({ poolId, poolName, jobs }: { poolId: string; poolName: string; jobs: { id: string; title: string }[] }) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!jobs.length) return null;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <p className="font-medium">Invite everyone in “{poolName}”</p>
      <Select aria-label="Job to invite them to" value={jobId} onChange={(e) => setJobId(e.target.value)}>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>
            {j.title}
          </option>
        ))}
      </Select>
      <Button
        type="button"
        size="sm"
        disabled={pending || !jobId}
        onClick={() =>
          start(async () => {
            const res = await invitePoolToJob(poolId, jobId, `We'd love you to apply for this role. You were in our ${poolName} pool from a previous application.`);
            setMsg(res.ok ? `Invited ${res.data!.invited}${res.data!.skipped ? `, skipped ${res.data!.skipped} (already invited, applied, or not open to offers)` : ""}.` : res.error);
          })
        }
      >
        <Send className="size-4" aria-hidden /> {pending ? "Inviting…" : "Invite the whole pool"}
      </Button>
      {msg ? <p className="text-[13px] text-muted-foreground">{msg}</p> : null}
    </div>
  );
}
