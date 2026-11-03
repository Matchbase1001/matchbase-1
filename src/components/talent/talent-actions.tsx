"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BookmarkPlus, Mail, X } from "lucide-react";
import { addToTalentPool, inviteCandidate, removeFromTalentPool } from "@/server/actions/marketplace";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent, DialogTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/overlay";

export function InviteDialog({
  candidateId,
  alias,
  jobs,
  orgName,
  preferredJobId,
}: {
  candidateId: string;
  alias: string;
  jobs: { id: string; title: string }[];
  orgName: string;
  /** Prefill from the vacancy used for discovery ranking. */
  preferredJobId?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const initialJob = preferredJobId && jobs.some((j) => j.id === preferredJobId) ? preferredJobId : (jobs[0]?.id ?? "");
  const [jobId, setJobId] = useState(initialJob);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const job = jobs.find((j) => j.id === jobId);

  const send = () =>
    start(async () => {
      const res = await inviteCandidate(candidateId, jobId, message);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(`Invitation sent to ${alias} in the app. Email delivery isn't configured.`);
      setOpen(false);
      setMessage("");
      setError(null);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" disabled={jobs.length === 0} title={jobs.length === 0 ? "You need an open job to invite candidates" : undefined}>
          <Mail /> Invite to apply
        </Button>
      </DialogTrigger>
      <DialogContent title={`Invite ${alias} to apply`} description="They'll see your organisation, the job and your message. They decide whether to apply and share their details.">
        <div className="space-y-4">
          <Field label="Job" htmlFor={`inv-job-${candidateId}`}>
            <Select id={`inv-job-${candidateId}`} value={jobId} onChange={(e) => setJobId(e.target.value)}>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Personal message" htmlFor={`inv-msg-${candidateId}`} required hint="Explain why you think the role suits them. 20–1,000 characters.">
            <Textarea
              id={`inv-msg-${candidateId}`}
              rows={4}
              maxLength={1000}
              value={message}
              placeholder={job ? `Hi — your experience looks like a good fit for our ${job.title} role at ${orgName}…` : undefined}
              onChange={(e) => setMessage(e.target.value)}
            />
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-danger-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={send} disabled={pending || message.trim().length < 20 || !jobId}>
              {pending ? "Sending…" : "Send invitation"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PoolMenu({ candidateId, pools, activePoolId }: { candidateId: string; pools: { id: string; name: string; has: boolean }[]; activePoolId?: string }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const add = (poolId: string | null, newName?: string) =>
    start(async () => {
      const res = await addToTalentPool(candidateId, poolId, newName);
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Saved to talent pool");
        setCreating(false);
        setName("");
        router.refresh();
      }
    });
  const remove = (poolId: string) =>
    start(async () => {
      const res = await removeFromTalentPool(candidateId, poolId);
      if (!res.ok) toast.error(res.error);
      else router.refresh();
    });

  if (creating) {
    return (
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          add(null, name);
        }}
      >
        <label htmlFor={`pool-new-${candidateId}`} className="sr-only">
          New pool name
        </label>
        <Input id={`pool-new-${candidateId}`} autoFocus className="h-8 w-40" placeholder="Pool name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" size="sm" variant="secondary" disabled={pending || name.trim().length < 2}>
          Save
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Cancel" onClick={() => setCreating(false)}>
          <X />
        </Button>
      </form>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="secondary" disabled={pending}>
          <BookmarkPlus /> Save
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Talent pools</DropdownMenuLabel>
        {pools.map((p) => (
          <DropdownMenuItem key={p.id} onSelect={() => (p.has ? remove(p.id) : add(p.id))}>
            {p.has ? `Remove from ${p.name}` : `Add to ${p.name}`}
            {p.id === activePoolId ? " (viewing)" : ""}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setCreating(true)}>New pool…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
