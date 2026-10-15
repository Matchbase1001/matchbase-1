"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dices, KeyRound, Link2, Pencil, UserPlus } from "lucide-react";
import type { MemberLocations } from "@/lib/domain/types";
import { resetMemberPasscode } from "@/server/actions/passcode";
import { inviteLink, inviteMember, removeMember, revokeInvitation, updateMember, type MemberAccessInput } from "@/server/actions/team";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { Checkbox, Switch } from "@/components/ui/primitives";

export interface SetChoice {
  id: string;
  name: string;
  description: string;
  assignedJobsOnly: boolean;
  fullAccess: boolean;
}

export interface TeamFormOptions {
  sets: SetChoice[];
  canAssignOwner: boolean;
  jobs: { id: string; title: string }[];
  locations: string[];
  canAssignLocations: boolean;
  myLocations: MemberLocations;
}

const OWNER_CHOICE: SetChoice = { id: "owner", name: "Account owner", description: "Everything, including billing and transferring ownership.", assignedJobsOnly: false, fullAccess: true };

function choicesFor(options: TeamFormOptions): SetChoice[] {
  return options.canAssignOwner ? [OWNER_CHOICE, ...options.sets] : options.sets;
}

function Section({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-4 first:border-t-0 first:pt-0">
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

function AccessFields({ idPrefix, value, onChange, options }: { idPrefix: string; value: MemberAccessInput; onChange: (v: MemberAccessInput) => void; options: TeamFormOptions }) {
  const choices = choicesFor(options);
  const selected = choices.find((c) => c.id === value.access);
  const set = (patch: Partial<MemberAccessInput>) => onChange({ ...value, ...patch });
  const assignable = options.myLocations === "all" ? options.locations : options.locations.filter((l) => (options.myLocations as string[]).includes(l));
  const selectedLocations = value.locations === "all" ? [] : value.locations;
  const isOwner = value.access === "owner";

  return (
    <>
      <Section title="Personal information">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Job title" htmlFor={`${idPrefix}-title`}>
            <Input id={`${idPrefix}-title`} value={value.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Phone" htmlFor={`${idPrefix}-phone`}>
            <Input id={`${idPrefix}-phone`} type="tel" autoComplete="off" value={value.phone} maxLength={30} onChange={(e) => set({ phone: e.target.value })} />
          </Field>
        </div>
        <Field label="Full legal name" htmlFor={`${idPrefix}-legal`} hint="Needed for authorised representatives.">
          <Input id={`${idPrefix}-legal`} autoComplete="off" value={value.legalName} maxLength={120} onChange={(e) => set({ legalName: e.target.value })} />
        </Field>
      </Section>

      <Section title="Access" description="Manage what this person can see and do across Matchbase.">
        <Field label="Permission set" htmlFor={`${idPrefix}-access`} hint={selected?.description}>
          <Select
            id={`${idPrefix}-access`}
            value={value.access}
            onChange={(e) => {
              const next = choices.find((c) => c.id === e.target.value);
              const rep = next?.fullAccess ? true : selected?.fullAccess ? false : value.authorisedRepresentative;
              set({ access: e.target.value, authorisedRepresentative: rep, locations: e.target.value === "owner" ? "all" : value.locations });
            }}
          >
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Link href="/employer/team/permissions" className="inline-block text-xs font-medium text-primary hover:underline">
          Create a new permission set
        </Link>
        {selected?.assignedJobsOnly ? (
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Assigned jobs</legend>
            <p className="mb-2 text-xs text-muted-foreground">This set only sees jobs they&apos;re assigned to or create.</p>
            <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-border p-2.5">
              {options.jobs.map((j) => (
                <label key={j.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={value.assignedJobIds.includes(j.id)}
                    onCheckedChange={(v) => set({ assignedJobIds: v ? [...value.assignedJobIds, j.id] : value.assignedJobIds.filter((x) => x !== j.id) })}
                  />
                  {j.title}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
      </Section>

      <Section
        title="Locations"
        description={
          isOwner ? "Account owners can access every location." : options.canAssignLocations ? "Choose which locations this person can see and manage jobs for." : "You don't have permission to change locations."
        }
      >
        <fieldset disabled={isOwner || !options.canAssignLocations} className="space-y-2 disabled:opacity-60">
          <legend className="sr-only">Locations</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${idPrefix}-loc-mode`} checked={value.locations === "all"} onChange={() => set({ locations: "all" })} disabled={options.myLocations !== "all"} />
            All locations
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={`${idPrefix}-loc-mode`} checked={value.locations !== "all"} onChange={() => set({ locations: selectedLocations })} />
            Selected locations
          </label>
          {value.locations !== "all" ? (
            <div className="grid max-h-40 gap-1.5 overflow-y-auto rounded-lg border border-border p-2.5 sm:grid-cols-2">
              {assignable.map((l) => (
                <label key={l} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={selectedLocations.includes(l)} onCheckedChange={(v) => set({ locations: v ? [...selectedLocations, l] : selectedLocations.filter((x) => x !== l) })} />
                  {l}
                </label>
              ))}
            </div>
          ) : null}
        </fieldset>
      </Section>

      <Section title="Authorised representative">
        <div className="flex items-start justify-between gap-4">
          <div>
            <label htmlFor={`${idPrefix}-rep`} className="text-sm">
              Allow this person to contact Matchbase Support on behalf of your business.
            </label>
            <p id={`${idPrefix}-rep-hint`} className="mt-0.5 text-xs text-muted-foreground">
              {selected?.fullAccess ? "Included with Full access and account owners." : "Needs a valid email, phone number and full legal name."}
            </p>
          </div>
          <Switch
            id={`${idPrefix}-rep`}
            aria-describedby={`${idPrefix}-rep-hint`}
            checked={!!selected?.fullAccess || value.authorisedRepresentative}
            disabled={!!selected?.fullAccess}
            onCheckedChange={(v) => set({ authorisedRepresentative: v })}
          />
        </div>
      </Section>
    </>
  );
}

function initialAccess(options: TeamFormOptions): MemberAccessInput {
  const fallback = options.sets.find((s) => s.name === "Recruiter") ?? options.sets[0];
  return { title: "", phone: "", legalName: "", access: fallback?.id ?? "", locations: options.myLocations, assignedJobIds: [], authorisedRepresentative: !!fallback?.fullAccess };
}

function randomPasscode() {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return (n[0] % 10000).toString().padStart(4, "0");
}

export function InviteMemberDialog({ options, siteUrl }: { options: TeamFormOptions; siteUrl: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<MemberAccessInput>(() => initialAccess(options));
  const [passcode, setPasscode] = useState("");
  const [result, setResult] = useState<{ link: string; passcode: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const reset = () => {
    setEmail("");
    setAccess(initialAccess(options));
    setPasscode("");
    setResult(null);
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
          <UserPlus /> Add team member
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl" title="Add a team member" description="Email delivery isn't configured, so you'll get a private link to share with them. It expires in 14 days.">
        {result ? (
          <div className="space-y-4">
            <p className="text-sm">
              Invitation created for <span className="font-medium">{email}</span>. Share this link with them directly:
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-subtle p-2">
              <code className="min-w-0 flex-1 truncate text-xs">{siteUrl + result.link}</code>
              <CopyButton value={siteUrl + result.link} />
            </div>
            {result.passcode ? (
              <div className="rounded-lg border border-border p-3">
                <p className="text-sm font-medium">Personal passcode</p>
                <p className="my-1 font-mono text-2xl tracking-[0.4em]" data-testid="new-passcode">
                  {result.passcode}
                </p>
                <p className="text-xs text-muted-foreground">This is the only time it&apos;s shown. Give it to them privately; they can change it in My account.</p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">They&apos;ll create their own personal passcode the first time they open a protected area.</p>
            )}
            <p className="text-xs text-muted-foreground">Anyone with the link can accept as {email}, so only send it to them.</p>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form
            className="max-h-[65vh] space-y-4 overflow-y-auto pr-1"
            onSubmit={(e) => {
              e.preventDefault();
              start(async () => {
                const res = await inviteMember({ email, passcode, ...access });
                if (!res.ok) {
                  setError(res.error);
                  return;
                }
                setError(null);
                setResult({ link: res.data!.link, passcode });
                router.refresh();
              });
            }}
          >
            <Field label="Email" htmlFor="tm-email" required>
              <Input id="tm-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <AccessFields idPrefix="tm" value={access} onChange={setAccess} options={options} />
            <Section title="Personal passcode" description="A 4-digit passcode they enter before opening billing, team or settings. Leave blank to let them create their own.">
              <div className="flex items-end gap-2">
                <Field label="Passcode" htmlFor="tm-passcode">
                  <Input id="tm-passcode" inputMode="numeric" autoComplete="off" maxLength={4} className="w-28 font-mono tracking-[0.4em]" value={passcode} onChange={(e) => setPasscode(e.target.value.replace(/\D/g, ""))} />
                </Field>
                <Button type="button" variant="secondary" onClick={() => setPasscode(randomPasscode())}>
                  <Dices /> Generate
                </Button>
              </div>
            </Section>
            {error ? (
              <p role="alert" className="text-sm text-danger-fg">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !email || (passcode.length > 0 && passcode.length !== 4)}>
                {pending ? "Creating…" : "Create invitation"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function EditMemberDialog({ memberId, name, initial, options, trigger }: { memberId: string; name: string; initial: MemberAccessInput; options: TeamFormOptions; trigger?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValue(initial);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="xs" variant="ghost" aria-label={`Edit ${name}`}>
            <Pencil /> Edit
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-xl" title={`Edit ${name}`} description="Changes take effect immediately and are recorded in the audit log.">
        <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
          <AccessFields idPrefix={`em-${memberId}`} value={value} onChange={setValue} options={options} />
          {error ? (
            <p role="alert" className="text-sm text-danger-fg">
              {error}
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await updateMember(memberId, value);
                if (!res.ok) {
                  setError(res.error);
                  return;
                }
                toast.success("Team member updated");
                setOpen(false);
                router.refresh();
              })
            }
          >
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ResetPasscodeButton({ memberId, name }: { memberId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmDialog
      trigger={
        <Button size="xs" variant="ghost" disabled={pending}>
          <KeyRound /> Reset passcode
        </Button>
      }
      title={`Reset ${name}'s passcode?`}
      description="Their current passcode stops working straight away. They'll create a new one with their account password the next time they open a protected area. Nobody can view an existing passcode."
      confirmLabel="Reset passcode"
      onConfirm={() =>
        start(async () => {
          const res = await resetMemberPasscode(memberId);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(`${name}'s passcode was reset`);
            router.refresh();
          }
        })
      }
    />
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
