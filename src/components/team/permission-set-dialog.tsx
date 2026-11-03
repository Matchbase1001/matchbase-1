"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus } from "lucide-react";
import {
  describeEffectiveAccess,
  LEVEL_PRESETS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type Permission,
} from "@/lib/access/permissions";
import type { PermissionLevel } from "@/lib/domain/types";
import { deletePermissionSet, savePermissionSet, type PermissionSetInput } from "@/server/actions/permission-sets";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlay";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const LEVELS: PermissionLevel[] = ["standard", "enhanced", "full"];

export function PermissionSetDialog({
  setId,
  initial,
  builtIn,
  grantable,
}: {
  setId?: string;
  initial?: PermissionSetInput;
  builtIn?: boolean;
  /** Permissions the current person may grant; the rest are shown but can't be ticked. */
  grantable: string[];
}) {
  const router = useRouter();
  const blank: PermissionSetInput = { name: "", description: "", level: "standard", permissions: [...LEVEL_PRESETS.standard.permissions], assignedJobsOnly: false };
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<PermissionSetInput>(initial ?? blank);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<PermissionSetInput>) => setValue((v) => ({ ...v, ...patch }));
  const toggle = (p: Permission, on: boolean) => set({ permissions: on ? [...value.permissions, p] : value.permissions.filter((x) => x !== p) });
  const preset = LEVEL_PRESETS[value.level].permissions;
  const customised = preset.length !== value.permissions.length || preset.some((p) => !value.permissions.includes(p));
  const preview = describeEffectiveAccess(value.permissions as Permission[]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setValue(initial ?? blank);
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        {setId ? (
          <Button size="xs" variant="ghost">
            <Pencil /> Edit
          </Button>
        ) : (
          <Button>
            <Plus /> Create permission set
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl" title={setId ? `Edit ${initial?.name}` : "Create permission set"} description="Everyone with this permission set gets these permissions. Changes apply to all of them straight away.">
        <div className="max-h-[65vh] space-y-5 overflow-y-auto pr-1">
          <Field label="Name" htmlFor="ps-name" required hint={builtIn ? "Built-in permission sets keep their name." : undefined}>
            <Input id="ps-name" value={value.name} maxLength={40} disabled={builtIn} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Description" htmlFor="ps-description">
            <Textarea id="ps-description" className="min-h-16" value={value.description} maxLength={160} onChange={(e) => set({ description: e.target.value })} />
          </Field>

          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Access level</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {LEVELS.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={value.level === l}
                  onClick={() => set({ level: l, permissions: LEVEL_PRESETS[l].permissions.filter((p) => grantable.includes(p)) })}
                  className={cn(
                    "rounded-lg border p-3 text-left transition-colors",
                    value.level === l ? "border-primary bg-primary-soft/40 ring-1 ring-primary" : "border-border hover:border-border-strong",
                  )}
                >
                  <span className="block text-sm font-medium">{LEVEL_PRESETS[l].label}</span>
                  <span className="block text-xs text-muted-foreground">{LEVEL_PRESETS[l].description}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1.5 flex items-center gap-2 text-[13px] font-medium">
              Customize {customised ? <span className="text-xs font-normal text-muted-foreground">(customised from {LEVEL_PRESETS[value.level].label})</span> : null}
            </legend>
            <div className="space-y-4 rounded-lg border border-border p-3">
              {PERMISSION_GROUPS.map((g) => (
                <div key={g.label}>
                  <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.label}</p>
                  <div className="space-y-1.5">
                    {g.permissions.map((p) => {
                      const allowed = grantable.includes(p);
                      return (
                        <label key={p} className={cn("flex items-center gap-2 text-sm", !allowed && "opacity-60")}>
                          <Checkbox checked={value.permissions.includes(p)} disabled={!allowed} onCheckedChange={(v) => toggle(p, !!v)} aria-label={PERMISSION_LABELS[p]} />
                          {PERMISSION_LABELS[p]}
                          {!allowed ? <span className="text-xs text-muted-foreground">(account owner only)</span> : null}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div>
                <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Job visibility</p>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={value.assignedJobsOnly} onCheckedChange={(v) => set({ assignedJobsOnly: !!v })} />
                  Only see jobs they&apos;re assigned to or create
                </label>
              </div>
            </div>
          </fieldset>

          <div className="rounded-lg border border-border bg-surface-subtle px-3 py-2.5 text-sm" role="status">
            <p className="font-medium text-foreground">Effective access</p>
            <p className="mt-1 text-muted-foreground">
              {preview.can.length ? `Can ${preview.can.map((l) => l.replace(/^Can /i, "").replace(/^[A-Z]/, (c) => c.toLowerCase())).join("; ")}.` : "No highlighted operational capabilities."}
              {preview.cannot.length ? ` Cannot ${preview.cannot.map((l) => l.replace(/^Cannot /i, "").toLowerCase()).join(", ")}.` : ""}
              {value.assignedJobsOnly ? " Limited to assigned jobs." : " All jobs in their locations."}
            </p>
          </div>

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
            disabled={pending || value.name.trim().length < 2 || value.permissions.length === 0}
            onClick={() =>
              start(async () => {
                const res = await savePermissionSet(setId ?? null, value);
                if (!res.ok) {
                  setError(res.error);
                  return;
                }
                toast.success(setId ? "Permission set updated" : "Permission set created");
                setOpen(false);
                router.refresh();
              })
            }
          >
            {setId ? "Save" : "Create"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DeletePermissionSetButton({ setId, name }: { setId: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmDialog
      trigger={
        <Button size="xs" variant="ghost" disabled={pending}>
          Delete
        </Button>
      }
      title={`Delete ${name}?`}
      description="You can only delete a permission set nobody is using."
      confirmLabel="Delete"
      destructive
      onConfirm={() =>
        start(async () => {
          const res = await deletePermissionSet(setId);
          if (!res.ok) toast.error(res.error);
          else {
            toast.success(`${name} deleted`);
            router.refresh();
          }
        })
      }
    />
  );
}
