"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Link2, Pencil, UserPlus } from "lucide-react";
import type { OrgRole } from "@/lib/domain/types";
import { inviteLink, inviteMember, removeMember, revokeInvitation, updateMember } from "@/server/actions/team";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { Checkbox } from "@/components/ui/primitives";

const ROLE_OPTIONS: { value: OrgRole; label: string; hint: string }[] = [
  { value: "owner", label: "Owner", hint: "Full access including billing." },
  { value: "admin", label: "Administrator", hint: "Everything except billing." },
  { value: "recruiter", label: "Recruiter", hint: "Jobs, candidates, clarifications and interviews." },
  { value: "hiring_manager", label: "Hiring manager", hint: "Only assigned jobs. Can review, give feedback and run planning tools." },
];

function RoleFields({
  idPrefix,
  role,
  setRole,
  title,
  setTitle,
  jobs,
  assigned,
  setAssigned,
  canAssignOwner,
}: {
  idPrefix: string;
  role: OrgRole;
  setRole: (r: OrgRole) => void;
  title: string;
  setTitle: (t: string) => void;
  jobs: { id: string; title: string }[];
  assigned: string[];
  setAssigned: (ids: string[]) => void;
  canAssignOwner: boolean;
}) {
  return (
    <>
      <Field label="Role" htmlFor={`${idPrefix}-role`} hint={ROLE_OPTIONS.find((r) => r.value === role)?.hint}>
        <Select id={`${idPrefix}-role`} value={role} onChange={(e) => setRole(e.target.value as OrgRole)}>
          {ROLE_OPTIONS.filter((r) => canAssignOwner || r.value !== "owner").map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Job title (optional)" htmlFor={`${idPrefix}-title`}>
        <Input id={`${idPrefix}-title`} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {role === "hiring_manager" ? (
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Assigned jobs</legend>
          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border p-2.5">
            {jobs.map((j) => (
              <label key={j.id} className="flex items-center gap-2 text-sm">
                <Checkbox checked={assigned.includes(j.id)} onCheckedChange={(v) => setAssigned(v ? [...assigned, j.id] : assigned.filter((x) => x !== j.id))} />
                {j.title}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
    </>
  );
}

export function InviteMemberDialog({ jobs, canAssignOwner, siteUrl }: { jobs: { id: string; title: string }[]; canAssignOwner: boolean; siteUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<OrgRole>("recruiter");
  const [title, setTitle] = useState("");
  const [assigned, setAssigned] = useState<string[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setEmail("");
    setRole("recruiter");
    setTitle("");
    setAssigned([]);
    setLink(null);
    setError(null);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus /> Invite member
        </Button>
      </DialogTrigger>
      <DialogContent title="Invite a team member" description="Email delivery isn't configured, so you'll get a private link to share with them. It expires in 14 days.">
        {link ? (
          <div className="space-y-3">
            <p className="text-sm">
              Invitation created for <span className="font-medium">{email}</span>. Share this link with them directly:
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-subtle p-2">
              <code className="min-w-0 flex-1 truncate text-xs">{siteUrl + link}</code>
              <CopyButton value={siteUrl + link} />
            </div>
            <p className="text-xs text-muted-foreground">Anyone with the link can accept as {email}, so only send it to them.</p>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await inviteMember({ email, role, title, assignedJobIds: assigned });
                if (!res.ok) {
                  setError(res.error);
                  return;
                }
                setError(null);
                setLink(res.data!.link);
                router.refresh();
              });
            }}
          >
            <Field label="Email" htmlFor="tm-email" required>
              <Input id="tm-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <RoleFields idPrefix="tm" role={role} setRole={setRole} title={title} setTitle={setTitle} jobs={jobs} assigned={assigned} setAssigned={setAssigned} canAssignOwner={canAssignOwner} />
            {error ? (
              <p role="alert" className="text-sm text-danger-fg">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !email}>
                {pending ? "Creating…" : "Create invitation"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function EditMemberDialog({
  memberId,
  name,
  initial,
  jobs,
  canAssignOwner,
}: {
  memberId: string;
  name: string;
  initial: { role: OrgRole; title: string; assignedJobIds: string[] };
  jobs: { id: string; title: string }[];
  canAssignOwner: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState(initial.role);
  const [title, setTitle] = useState(initial.title);
  const [assigned, setAssigned] = useState(initial.assignedJobIds);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="ghost" aria-label={`Edit ${name}`}>
          <Pencil /> Edit
        </Button>
      </DialogTrigger>
      <DialogContent title={`Edit ${name}`} description="Role changes take effect immediately and are recorded in the audit log.">
        <div className="space-y-4">
          <RoleFields
            idPrefix={`em-${memberId}`}
            role={role}
            setRole={setRole}
            title={title}
            setTitle={setTitle}
            jobs={jobs}
            assigned={assigned}
            setAssigned={setAssigned}
            canAssignOwner={canAssignOwner}
          />
          {error ? (
            <p role="alert" className="text-sm text-danger-fg">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await updateMember(memberId, { role, title, assignedJobIds: assigned });
                  if (!res.ok) {
                    setError(res.error);
                    return;
                  }
                  toast.success("Member updated");
                  setOpen(false);
                  router.refresh();
                })
              }
            >
              Save
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RemoveMemberButton({ memberId, name }: { memberId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmDialog
      trigger={
        <Button size="xs" variant="ghost" disabled={pending}>
          Remove
        </Button>
      }
      title={`Remove ${name}?`}
      description="They'll lose access to this organisation immediately. Their notes and history stay."
      confirmLabel="Remove"
      destructive
      onConfirm={() =>
        start(async () => {
          const res = await removeMember(memberId);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(`${name} removed`);
            router.refresh();
          }
        })
      }
    />
  );
}

export function InvitationActions({ id, siteUrl }: { id: string; siteUrl: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-1.5">
      <Button
        size="xs"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await inviteLink(id);
            if (!res.ok) {
              toast.error(res.error);
              return;
            }
            await navigator.clipboard.writeText(siteUrl + res.data!.link).catch(() => undefined);
            toast.success("A fresh invitation link was copied to your clipboard.");
          })
        }
      >
        <Link2 /> Copy link
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await revokeInvitation(id);
            if (!res.ok) toast.error(res.error);
            else router.refresh();
          })
        }
      >
        Revoke
      </Button>
    </div>
  );
}
