"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { selectManageWorkspace } from "@/server/actions/workspaces";
import { cn } from "@/lib/utils";

export function WorkspaceSwitcher({
  workplaces,
  selectedId,
  collapsed,
}: {
  workplaces: { id: string; label: string }[];
  selectedId?: string;
  collapsed?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const selected = workplaces.find((item) => item.id === selectedId) ?? workplaces[0];

  if (collapsed) {
    return (
      <Link
        href="/employer/workspaces/new"
        className="mb-2 flex h-9 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white"
        aria-label="Create a workspace"
      >
        <Plus className="size-[18px]" aria-hidden />
      </Link>
    );
  }

  return (
    <div className="mb-3 px-0.5">
      <div className="mb-1.5 flex items-center justify-between px-2">
        <p className="text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase">Workspace</p>
        <Link
          href="/employer/workspaces/new"
          className="flex size-6 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white"
          aria-label="Create a workspace"
        >
          <Plus className="size-3.5" aria-hidden />
        </Link>
      </div>
      {workplaces.length ? (
        <div className="relative">
          <button
            type="button"
            disabled={pending}
            aria-expanded={open}
            aria-haspopup="listbox"
            onClick={() => setOpen((value) => !value)}
            className="flex h-9 w-full items-center justify-between rounded-md bg-sidebar-accent/50 px-2.5 text-left text-sm font-medium text-white"
          >
            <span className="truncate">{pending ? "Switching…" : selected?.label ?? "Select workspace"}</span>
            <span aria-hidden>▾</span>
          </button>
          {open ? (
            <ul role="listbox" className="absolute z-20 mt-1 w-full rounded-md border border-sidebar-border bg-sidebar p-1 shadow-lg">
              {workplaces.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={item.id === selected?.id}
                    className={cn(
                      "block w-full rounded-md px-2 py-1.5 text-left text-sm",
                      item.id === selected?.id ? "bg-sidebar-accent text-white" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white",
                    )}
                    onClick={() => {
                      setOpen(false);
                      if (item.id === selected?.id) return;
                      start(async () => {
                        const res = await selectManageWorkspace(item.id);
                        if (!res.ok) {
                          toast.error(res.error);
                          return;
                        }
                        router.refresh();
                      });
                    }}
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <Link href="/employer/workspaces/new" className="block rounded-md bg-sidebar-accent/50 px-2.5 py-2 text-sm text-white">
          Create a workspace
        </Link>
      )}
    </div>
  );
}
