"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { toast } from "sonner";
import type { Employee } from "@/lib/domain/workforce";
import { filterTeamEmployees, formatTeamDate, splitEmployeeName, tenureLabel, type TeamListTab } from "@/lib/workforce/team-list";
import { moveTeamMembers } from "@/server/actions/workforce";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const MOVE_LABELS: Record<TeamListTab, string> = {
  users: "Users",
  admins: "Admins",
  archived: "Archived",
};

export function MyTeamTable({
  employees,
  counts,
}: {
  employees: Employee[];
  counts: { users: number; admins: number; archived: number };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const tabParam = sp.get("tab");
  const tab: TeamListTab = tabParam === "admins" || tabParam === "archived" ? tabParam : "users";
  const q = sp.get("q") ?? "";
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [pending, start] = useTransition();

  const rows = useMemo(() => filterTeamEmployees(employees, tab, q), [employees, tab, q]);
  const selectedIds = rows.filter((r) => selected[r.id]).map((r) => r.id);
  const allSelected = rows.length > 0 && rows.every((r) => selected[r.id]);
  const destinations = (["users", "admins", "archived"] as TeamListTab[]).filter((d) => d !== tab);

  function setTab(next: TeamListTab) {
    const params = new URLSearchParams(sp.toString());
    if (next === "users") params.delete("tab");
    else params.set("tab", next);
    setSelected({});
    router.replace(`${pathname}?${params.toString()}`);
  }

  function setQuery(value: string) {
    const params = new URLSearchParams(sp.toString());
    if (value) params.set("q", value);
    else params.delete("q");
    router.replace(`${pathname}?${params.toString()}`);
  }

  function moveSelected(destination: TeamListTab) {
    if (!selectedIds.length) return;
    start(async () => {
      const res = await moveTeamMembers({ employeeIds: selectedIds, destination });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`Moved ${res.data?.moved ?? selectedIds.length} to ${MOVE_LABELS[destination]}`);
      setSelected({});
      router.refresh();
    });
  }

  const tabs: { id: TeamListTab; label: string; count: number }[] = [
    { id: "users", label: "Users", count: counts.users },
    { id: "admins", label: "Admins", count: counts.admins },
    { id: "archived", label: "Archived", count: counts.archived },
  ];

  return (
    <div className="space-y-4" data-testid="my-team-table">
      <nav
        aria-label="Team segments"
        className="relative flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 px-1.5 pt-1.5 backdrop-blur-sm"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 rounded-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              tab === t.id
                ? "border-primary bg-primary-soft/60 text-foreground"
                : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
            )}
          >
            {t.label} <span className="tabular-nums text-muted-foreground">({t.count})</span>
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5 backdrop-blur-sm">
        <div className="relative max-w-sm min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Search team"
            placeholder="Search"
            className="pl-8"
            defaultValue={q}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {selectedIds.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2" data-testid="my-team-bulk-actions">
            <span className="text-sm text-muted-foreground">{selectedIds.length} selected</span>
            {destinations.map((d) => (
              <Button key={d} type="button" variant="secondary" size="sm" disabled={pending} onClick={() => moveSelected(d)}>
                Move to {MOVE_LABELS[d]}
              </Button>
            ))}
          </div>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-surface/60 px-4 py-10 text-center text-sm text-muted-foreground backdrop-blur-sm">No people in this list.</p>
      ) : (
        <div className="rounded-xl border border-border bg-surface/80 backdrop-blur-sm">
          <Table>
            <THead>
              <TR>
                <TH className="w-10">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(c) => {
                      const on = c === true;
                      setSelected((prev) => {
                        const next = { ...prev };
                        for (const r of rows) next[r.id] = on;
                        return next;
                      });
                    }}
                    aria-label="Select all"
                  />
                </TH>
                <TH>First name</TH>
                <TH>Last name</TH>
                <TH>Last login</TH>
                <TH>Employment start</TH>
                <TH>Title</TH>
                <TH>Kiosk code</TH>
                <TH>Date added</TH>
                <TH>Added by</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((e) => {
                const { firstName, lastName } = splitEmployeeName(e.fullName);
                const tenure = tenureLabel(e.startDate);
                const href = `/employer/employees/${e.id}`;
                return (
                  <TR key={e.id} data-state={selected[e.id] ? "selected" : undefined}>
                    <TD>
                      <Checkbox
                        checked={!!selected[e.id]}
                        onCheckedChange={(c) => setSelected((prev) => ({ ...prev, [e.id]: c === true }))}
                        aria-label={`Select ${e.fullName}`}
                      />
                    </TD>
                    <TD>
                      <Link href={href} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                        <Avatar name={e.fullName} className="size-7 text-[10px]" tone={e.teamAccess === "admin" ? "primary" : "neutral"} />
                        <span className="flex items-center gap-1.5">
                          {firstName}
                          {e.teamAccess === "admin" && tab === "admins" ? (
                            <Badge tone="primary" className="px-1.5 py-0 text-[10px]">
                              Admin
                            </Badge>
                          ) : null}
                        </span>
                      </Link>
                    </TD>
                    <TD>
                      <Link href={href} className="hover:text-primary hover:underline">
                        {lastName || "—"}
                      </Link>
                    </TD>
                    <TD className="tabular-nums text-muted-foreground">{formatTeamDate(e.lastLoginAt)}</TD>
                    <TD className="text-muted-foreground">
                      <span className="tabular-nums">{formatTeamDate(e.startDate)}</span>
                      {tenure ? <span className="text-muted-foreground/80"> · {tenure}</span> : null}
                    </TD>
                    <TD>{e.roleTitle || "—"}</TD>
                    <TD className="font-mono tabular-nums">{e.kioskCode ?? "—"}</TD>
                    <TD className="tabular-nums text-muted-foreground">{formatTeamDate(e.createdAt)}</TD>
                    <TD>
                      {e.addedByName ? (
                        <span className="flex items-center gap-2">
                          <Avatar name={e.addedByName} className="size-6 text-[9px]" />
                          <span className="truncate">{e.addedByName}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}
    </div>
  );
}
