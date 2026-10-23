"use client";

import * as React from "react";
import { AlertDialog as RAlert, Dialog as RDialog, DropdownMenu as RMenu, Popover as RPopover } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

export const Dialog = RDialog.Root;
export const DialogTrigger = RDialog.Trigger;
export const DialogClose = RDialog.Close;

export function DialogContent({ className, children, title, description, ...props }: React.ComponentProps<typeof RDialog.Content> & { title: React.ReactNode; description?: React.ReactNode }) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-50 bg-navy/40 backdrop-blur-[1px] dark:bg-black/60" />
      <RDialog.Content
        className={cn(
          "fixed top-1/2 left-1/2 z-50 flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-border bg-surface shadow-2xl focus-visible:outline-none",
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <RDialog.Title className="text-base font-semibold">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="mt-1 text-[13px] text-muted-foreground">{description}</RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{title}</RDialog.Description>
            )}
          </div>
          <RDialog.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </RDialog.Close>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </RDialog.Content>
    </RDialog.Portal>
  );
}

// ---------------------------------------------------------------------------
// Sheet (side drawer)
// ---------------------------------------------------------------------------

export const Sheet = RDialog.Root;
export const SheetTrigger = RDialog.Trigger;

export function SheetContent({
  className,
  children,
  title,
  description,
  side = "right",
  ...props
}: React.ComponentProps<typeof RDialog.Content> & { title: React.ReactNode; description?: React.ReactNode; side?: "right" | "left" }) {
  return (
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-50 bg-navy/40 dark:bg-black/60" />
      <RDialog.Content
        className={cn(
          "fixed top-0 z-50 flex h-full w-full max-w-xl flex-col border-border bg-surface shadow-2xl focus-visible:outline-none",
          side === "right" ? "right-0 border-l" : "left-0 border-r",
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <RDialog.Title className="truncate text-base font-semibold">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="mt-0.5 text-[13px] text-muted-foreground">{description}</RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{title}</RDialog.Description>
            )}
          </div>
          <RDialog.Close asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close panel">
              <X />
            </Button>
          </RDialog.Close>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </RDialog.Content>
    </RDialog.Portal>
  );
}

// ---------------------------------------------------------------------------
// Confirmation dialog for destructive actions
// ---------------------------------------------------------------------------

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = "Confirm",
  destructive,
  onConfirm,
  open,
  onOpenChange,
}: {
  /** Optional when controlling the dialog with `open` / `onOpenChange` (e.g. from a menu item). */
  trigger?: React.ReactNode;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void | Promise<void>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <RAlert.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RAlert.Trigger asChild>{trigger}</RAlert.Trigger> : null}
      <RAlert.Portal>
        <RAlert.Overlay className="fixed inset-0 z-50 bg-navy/40 dark:bg-black/60" />
        <RAlert.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-surface p-5 shadow-2xl">
          <RAlert.Title className="text-base font-semibold">{title}</RAlert.Title>
          <RAlert.Description asChild>
            <div className="mt-2 text-sm text-muted-foreground">{description}</div>
          </RAlert.Description>
          <div className="mt-5 flex justify-end gap-2">
            <RAlert.Cancel asChild>
              <Button variant="secondary">Cancel</Button>
            </RAlert.Cancel>
            <RAlert.Action asChild>
              <Button variant={destructive ? "danger" : "primary"} onClick={() => void onConfirm()}>
                {confirmLabel}
              </Button>
            </RAlert.Action>
          </div>
        </RAlert.Content>
      </RAlert.Portal>
    </RAlert.Root>
  );
}

// ---------------------------------------------------------------------------
// Dropdown menu
// ---------------------------------------------------------------------------

export const DropdownMenu = RMenu.Root;
export const DropdownMenuTrigger = RMenu.Trigger;

export function DropdownMenuContent({ className, align = "end", ...props }: React.ComponentProps<typeof RMenu.Content>) {
  return (
    <RMenu.Portal>
      <RMenu.Content align={align} sideOffset={6} className={cn("z-50 min-w-48 overflow-hidden rounded-lg border border-border bg-surface p-1 text-foreground shadow-lg", className)} {...props} />
    </RMenu.Portal>
  );
}

export function DropdownMenuItem({ className, ...props }: React.ComponentProps<typeof RMenu.Item>) {
  return (
    <RMenu.Item
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-neutral-bg [&_svg]:size-4 [&_svg]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof RMenu.Label>) {
  return <RMenu.Label className={cn("px-2.5 py-1.5 text-xs font-medium text-muted-foreground", className)} {...props} />;
}

export function DropdownMenuSeparator() {
  return <RMenu.Separator className="my-1 h-px bg-border" />;
}

// ---------------------------------------------------------------------------
// Popover
// ---------------------------------------------------------------------------

export const Popover = RPopover.Root;
export const PopoverTrigger = RPopover.Trigger;

export function PopoverContent({ className, align = "end", ...props }: React.ComponentProps<typeof RPopover.Content>) {
  return (
    <RPopover.Portal>
      <RPopover.Content
        align={align}
        sideOffset={6}
        className={cn("z-50 w-80 rounded-lg border border-border bg-surface p-0 text-foreground shadow-lg focus-visible:outline-none", className)}
        {...props}
      />
    </RPopover.Portal>
  );
}
