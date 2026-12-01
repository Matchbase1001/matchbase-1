"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { toast } from "sonner";
import type { Employee } from "@/lib/domain/workforce";
import { employmentStatusLabel, teamMemberNextAction } from "@/lib/workforce/employment-lifecycle";
import {
  employmentTypeLabel,
  filterTeamEmployees,
  parseTeamListTab,
  workplaceLabelsForEmployee,
  type TeamListTab,
  type TeamMoveDestination,
} from "@/lib/workforce/team-list";
import { moveTeamMembers } from "@/server/actions/workforce";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";
import { EmployeeCsvImportButton } from "@/components/workforce/employee-csv-import";
import { MakeEmployeeActiveButton } from "@/components/workforce/make-employee-active-button";
import { OffboardingFromSelection } from "@/components/workforce/offboarding-wizard";

const TAB_LABELS: Record<TeamListTab, string> = {
  active: "Active",
  onboarding: "Onboarding",
  former: "Former",
};

export function MyTeamTable({
  employees,
  counts,
  workplaces,
  openOnboardingByEmployee = {},
  canFlags,
  photoByEmployeeId = {},
}: {
  employees: Employee[];
  counts: { active: number; onboarding: number; former: number };
  workplaces: { id: string; label: string }[];
  openOnboardingByEmployee?: Record<string, number>;
  canFlags: { manageAccess: boolean; offboard: boolean; import: boolean; activate: boolean };
  /** Present only when that person has a profile photo. */
  photoByEmployeeId?: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const tab = parseTeamListTab(sp.get("tab"));
  const q = sp.get("q") ?? "";
  const workplaceId = sp.get("workplaceId") ?? "";
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [pending, start] = useTransition();
  const [adminDetails, setAdminDetails] = useState(false);

  const rows = useMemo(
    () => filterTeamEmployees(employees, tab, q, workplaceId || undefined),
    [employees, tab, q, workplaceId],
  );
  const selectedIds = rows.filter((r) => selected[r.id]).map((r) => r.id);
  const allSelected = rows.length > 0 && rows.every((r) => selected[r.id]);

  function setTab(next: TeamListTab) {
    const params = new URLSearchParams(sp.toString());
    if (next === "active") params.delete("tab");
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

  function setWorkplace(value: string) {
    const params = new URLSearchParams(sp.toString());
    if (value) params.set("workplaceId", value);
    else params.delete("workplaceId");
    setSelected({});
    router.replace(`${pathname}?${params.toString()}`);
  }

  function moveSelected(destination: TeamMoveDestination, successLabel: string) {
    if (!selectedIds.length) return;
    start(async () => {
      const res = await moveTeamMembers({ employeeIds: selectedIds, destination });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${successLabel} · ${res.data?.moved ?? selectedIds.length} people`);
      setSelected({});
      router.refresh();
    });
  }

  const tabs: { id: TeamListTab; label: string; count: number }[] = [
    { id: "active", label: TAB_LABELS.active, count: counts.active },
    { id: "onboarding", label: TAB_LABELS.onboarding, count: counts.onboarding },
    { id: "former", label: TAB_LABELS.former, count: counts.former },
  ];

  const showBulk = selectedIds.length > 0 && (canFlags.offboard || canFlags.manageAccess);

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
        {workplaces.length > 0 ? (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="sr-only">Location</span>
            <select
              aria-label="Filter by location"
              className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-foreground"
              value={workplaceId}
              onChange={(e) => setWorkplace(e.target.value)}
            >
              <option value="">All locations</option>
              {workplaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={adminDetails} onCheckedChange={(c) => setAdminDetails(c === true)} aria-label="Show admin details" />
          Admin details
        </label>
        <EmployeeCsvImportButton canImport={canFlags.import} />
        {canFlags.offboard && tab !== "former" && selectedIds.length === 1 ? (
          <OffboardingFromSelection
            employeeId={selectedIds[0]!}
            employeeName={rows.find((r) => r.id === selectedIds[0])?.fullName ?? "Team member"}
            canOffboard
          />
        ) : null}
        {showBulk ? (
          <div className="flex flex-wrap items-center gap-2" data-testid="my-team-bulk-actions">
            <span className="text-sm text-muted-foreground">{selectedIds.length} selected</span>
            {canFlags.offboard && tab !== "former" && selectedIds.length > 1 ? (
              <Button
                key="end"
                type="button"
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => moveSelected("archived", "Employment ended — moved to Former employees")}
                title="Power action: ends employment for all selected without the guided wizard"
              >
                Bulk end employment
              </Button>
            ) : null}
            {canFlags.offboard && tab === "former" ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() => moveSelected("users", "Reactivated as active")}
              >
                Reactivate
              </Button>
            ) : null}
            {canFlags.manageAccess && tab !== "former" ? (
              <>
                <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => moveSelected("admins", "Granted admin access")}>
                  Grant admin access
                </Button>
                <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={() => moveSelected("users", "Set as user access")}>
                  Set as user
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-surface/60 px-4 py-10 text-center text-sm text-muted-foreground backdrop-blur-sm">
          No people in this list.
        </p>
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
                <TH>Name</TH>
                <TH>Role</TH>
                <TH>Location</TH>
                <TH>Employment type</TH>
                <TH>Status</TH>
                <TH>Hours / next action</TH>
                {adminDetails ? (
                  <>
                    <TH>Last login</TH>
                    <TH>Kiosk code</TH>
                    <TH>Added by</TH>
                  </>
                ) : null}
              </TR>
            </THead>
            <TBody>
              {rows.map((e) => {
                const href = `/employer/employees/${e.id}`;
                const status = employmentStatusLabel(e.status);
                const next = teamMemberNextAction(e, openOnboardingByEmployee[e.id] ?? 0);
                return (
                  <TR
                    key={e.id}
                    data-state={selected[e.id] ? "selected" : undefined}
                    className="cursor-pointer"
                    onClick={(event) => {
                      const target = event.target as HTMLElement;
                      if (target.closest("a, button, input, label, [role='checkbox']")) return;
                      if (event.metaKey || event.ctrlKey) {
                        window.open(href, "_blank", "noopener,noreferrer");
                        return;
                      }
                      router.push(href);
                    }}
                    onAuxClick={(event) => {
                      const target = event.target as HTMLElement;
                      if (target.closest("a, button, input, label, [role='checkbox']")) return;
                      if (event.button !== 1) return;
                      window.open(href, "_blank", "noopener,noreferrer");
                    }}
                  >
                    <TD>
                      <Checkbox
                        checked={!!selected[e.id]}
                        onCheckedChange={(c) => setSelected((prev) => ({ ...prev, [e.id]: c === true }))}
                        aria-label={`Select ${e.fullName}`}
                      />
                    </TD>
                    <TD>
                      <Link href={href} className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline">
                        <Avatar name={e.fullName} src={photoByEmployeeId[e.id]} className="size-7 text-[10px]" tone={e.teamAccess === "admin" ? "primary" : "neutral"} />
                        <span className="flex items-center gap-1.5">
                          {e.fullName}
                          {e.teamAccess === "admin" ? (
                            <Badge tone="primary" className="px-1.5 py-0 text-[10px]">
                              Admin
                            </Badge>
                          ) : null}
                        </span>
                      </Link>
                    </TD>
                    <TD>{e.roleTitle || "—"}</TD>
                    <TD className="text-muted-foreground">{workplaceLabelsForEmployee(e.workplaceIds, workplaces)}</TD>
                    <TD className="capitalize">{employmentTypeLabel(e.employmentTypes)}</TD>
                    <TD>
                      <Badge tone={e.status === "onboarding" || e.status === "pending" ? "warning" : e.status === "ended" || e.status === "inactive" ? "neutral" : "outline"} className="capitalize">
                        {status}
                      </Badge>
                    </TD>
                    <TD className="text-muted-foreground">
                      <div className="flex flex-col items-start gap-1.5">
                        <span>{next}</span>
                        {canFlags.activate && (e.status === "onboarding" || e.status === "pending") ? (
                          <MakeEmployeeActiveButton employeeId={e.id} employeeName={e.fullName} size="xs" />
                        ) : null}
                      </div>
                    </TD>
                    {adminDetails ? (
                      <>
                        <TD className="tabular-nums text-muted-foreground">{e.lastLoginAt ? new Date(e.lastLoginAt).toLocaleDateString("en-AU") : "—"}</TD>
                        <TD className="font-mono tabular-nums">{e.kioskCode ?? "—"}</TD>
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
                      </>
                    ) : null}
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
