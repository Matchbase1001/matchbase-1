"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCheck, CornerUpLeft, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { Input } from "@/components/ui/form-controls";
import { TIME_FLAG_HELP, TIME_FLAG_LABEL, type TimeFlag } from "@/lib/workforce/time-exceptions";
import { approveTimesheets, returnTimesheetForFix } from "@/server/actions/time-approval";

export interface ReviewRow {
  id: string;
  employeeName: string;
  date: string;
  startTime: string;
  endTime: string;
  paidHours: string;
  status: "submitted" | "approved" | "returned" | "draft";
  returnReason?: string;
  flags: TimeFlag[];
  geoNote?: string;
  /** You can't approve your own. */
  ownSheet: boolean;
}

type Tab = "attention" | "clean" | "approved" | "returned";

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function TimeReviewTable({ rows }: { rows: ReviewRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [tab, setTab] = useState<Tab>(() => (rows.some((r) => r.status === "submitted" && r.flags.length) ? "attention" : "clean"));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [returning, setReturning] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const groups = useMemo(
    () => ({
      attention: rows.filter((r) => r.status === "submitted" && r.flags.length > 0),
      clean: rows.filter((r) => r.status === "submitted" && r.flags.length === 0),
      approved: rows.filter((r) => r.status === "approved"),
      returned: rows.filter((r) => r.status === "returned"),
    }),
    [rows],
  );
  const list = groups[tab];
  const approvable = (r: ReviewRow) => r.status === "submitted" && !r.ownSheet;

  const approve = (ids: string[]) =>
    start(async () => {
      const res = await approveTimesheets({ ids });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { approved, skipped } = res.data!;
      if (approved) toast.success(`${approved} timesheet${approved === 1 ? "" : "s"} approved`);
      if (skipped.length) toast.error(`${skipped.length} not approved: ${skipped[0]!.reason}`);
      setSelected(new Set());
      router.refresh();
    });

  const sendBack = (id: string) =>
    start(async () => {
      const res = await returnTimesheetForFix({ id, reason });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Sent back to fix");
      setReturning(null);
      setReason("");
      router.refresh();
    });

  const tabs: { id: Tab; label: string }[] = [
    { id: "attention", label: "Needs a look" },
    { id: "clean", label: "Ready to approve" },
    { id: "approved", label: "Approved" },
    { id: "returned", label: "Sent back" },
  ];
  const selectable = list.filter(approvable);
  const allChecked = selectable.length > 0 && selectable.every((r) => selected.has(r.id));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <nav className="flex gap-1" aria-label="Timesheet groups">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setSelected(new Set());
              }}
              aria-current={tab === t.id ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.id ? "bg-surface text-foreground shadow-xs ring-1 ring-border" : "text-muted-foreground hover:text-foreground"}`}
            >
              {t.label} <span className="ml-1 text-xs text-muted-foreground tabular-nums">{groups[t.id].length}</span>
            </button>
          ))}
        </nav>
        <div className="ml-auto flex gap-2">
          {tab === "clean" && groups.clean.some(approvable) ? (
            <Button type="button" disabled={pending} onClick={() => approve(groups.clean.filter(approvable).map((r) => r.id))}>
              <CheckCheck /> Approve all {groups.clean.filter(approvable).length} ready
            </Button>
          ) : null}
          {selected.size ? (
            <Button type="button" variant="secondary" disabled={pending} onClick={() => approve([...selected])}>
              Approve {selected.size} selected
            </Button>
          ) : null}
        </div>
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-6 text-center text-sm text-muted-foreground">
          {tab === "attention" ? "Nothing needs a look in this period." : tab === "clean" ? "No timesheets waiting." : "None in this period."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle text-left text-xs text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2">
                  {selectable.length ? <Checkbox aria-label="Select all" checked={allChecked} onCheckedChange={(v) => setSelected(v ? new Set(selectable.map((r) => r.id)) : new Set())} /> : null}
                </th>
                <th className="px-3 py-2 font-medium">Person</th>
                <th className="px-3 py-2 font-medium">Day</th>
                <th className="px-3 py-2 font-medium">Times</th>
                <th className="px-3 py-2 text-right font-medium">Paid hours</th>
                <th className="px-3 py-2 font-medium">{tab === "returned" ? "Reason" : "Check"}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    {approvable(r) ? (
                      <Checkbox
                        aria-label={`Select ${r.employeeName} ${r.date}`}
                        checked={selected.has(r.id)}
                        onCheckedChange={(v) =>
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (v) next.add(r.id);
                            else next.delete(r.id);
                            return next;
                          })
                        }
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-medium">{r.employeeName}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{dayLabel(r.date)}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {r.startTime}–{r.endTime}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.paidHours}</td>
                  <td className="px-3 py-2">
                    {tab === "returned" ? (
                      <span className="text-[13px]">{r.returnReason}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {r.flags.length ? (
                          r.flags.map((f) => (
                            <Badge key={f} tone={f === "location_mismatch" || f === "location_uncertain" || f === "no_location" ? "danger" : "warning"} title={TIME_FLAG_HELP[f]}>
                              {TIME_FLAG_LABEL[f]}
                            </Badge>
                          ))
                        ) : (
                          <Badge tone="positive">OK</Badge>
                        )}
                        {r.ownSheet ? <Badge tone="neutral">Your own</Badge> : null}
                      </div>
                    )}
                    {r.geoNote ? (
                      <p className="mt-1 flex items-center gap-1 text-[12px] text-muted-foreground">
                        <MapPin className="size-3" aria-hidden /> {r.geoNote}
                      </p>
                    ) : null}
                    {returning === r.id ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What needs fixing?" className="h-8 max-w-xs" autoFocus />
                        <Button type="button" size="sm" disabled={pending || reason.trim().length < 3} onClick={() => sendBack(r.id)}>
                          Send back
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setReturning(null)}>
                          Cancel
                        </Button>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {approvable(r) ? (
                      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => approve([r.id])}>
                        Approve
                      </Button>
                    ) : null}
                    {r.status === "submitted" || r.status === "approved" ? (
                      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setReturning(r.id)} aria-label={`Send back ${r.employeeName}`}>
                        <CornerUpLeft />
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
