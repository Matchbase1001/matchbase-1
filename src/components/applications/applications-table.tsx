"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createColumnHelper, rowSelectionFeature, tableFeatures, useTable, type RowSelectionState } from "@tanstack/react-table";
import { toast } from "sonner";
import { CircleDashed, Columns3, Download, Flag, ListPlus, MessageSquareText, MoveRight, X } from "lucide-react";
import type { PipelineStage } from "@/lib/domain/types";
import { SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import { addToShortlist, bulkRequestMissingInfo, moveApplicationStage } from "@/server/actions/applications";
import type { ApplicationRow } from "@/server/queries/applications";
import { EssentialBadge, ScoreMeter, StageBadge } from "@/components/matching/status";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/primitives";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Dialog, DialogContent } from "@/components/ui/overlay";
import { Input, Field } from "@/components/ui/form-controls";
import { formatDate, cn } from "@/lib/utils";

const features = tableFeatures({ rowSelectionFeature });

function MarkedBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-primary">
      <Flag className="size-3 fill-primary" aria-hidden /> Marked for review
    </span>
  );
}
const helper = createColumnHelper<typeof features, ApplicationRow>();

function buildColumns(showJob: boolean) {
  return helper.columns([
    helper.display({
      id: "select",
      header: ({ table }) => (
        <Checkbox
          aria-label="Select all on this page"
          checked={table.getIsAllPageRowsSelected() ? true : table.getIsSomePageRowsSelected() ? "indeterminate" : false}
          onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
        />
      ),
      cell: ({ row }) => <Checkbox aria-label={`Select ${row.original.candidateName}`} checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} />,
    }),
    helper.accessor("candidateName", {
      header: "Candidate",
      cell: ({ row }) => {
        const r = row.original;
        return (
          <div className="flex min-w-56 items-center gap-3">
            <Avatar name={r.candidateName} />
            <div className="min-w-0">
              <Link href={`/employer/candidates/${r.id}`} className="font-medium hover:text-primary hover:underline">
                {r.candidateName}
              </Link>
              <p className="truncate text-xs text-muted-foreground">
                {showJob ? `${r.jobTitle} · ` : ""}
                {r.location}
              </p>
            </div>
            {r.verifiedEmployment > 0 ? <Badge tone="positive">{r.verifiedEmployment} employer verified</Badge> : null}
            {r.markedForReview ? <MarkedBadge /> : null}
          </div>
        );
      },
    }),
    helper.accessor("essential", { header: "Essentials", cell: ({ getValue }) => <EssentialBadge outcome={getValue()} /> }),
    helper.accessor("score", {
      header: "Preference",
      cell: ({ row }) =>
        row.original.essential === "does_not_meet" ? <span className="text-xs text-muted-foreground">—</span> : <ScoreMeter score={row.original.score} coverage={row.original.coverage} compact />,
    }),
    helper.display({
      id: "missing",
      header: "Missing information",
      cell: ({ row }) => {
        const r = row.original;
        if (!r.missingCount) return <span className="text-xs text-muted-foreground">None</span>;
        return (
          <div className="max-w-64">
            <p className="flex items-center gap-1 text-xs font-medium text-warning-fg">
              <CircleDashed className="size-3.5" aria-hidden /> {r.missingCount} item{r.missingCount > 1 ? "s" : ""}
              {r.pendingClarifications ? (
                <Badge tone="warning" className="ml-1">
                  Asked
                </Badge>
              ) : null}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={r.firstMissing}>
              {r.firstMissing}
            </p>
          </div>
        );
      },
    }),
    helper.accessor("stage", { header: "Stage", cell: ({ getValue }) => <StageBadge stage={getValue()} /> }),
    helper.accessor("source", { header: "Source", cell: ({ getValue }) => <span className="text-xs whitespace-nowrap text-muted-foreground">{SOURCE_CHANNEL_LABELS[getValue()]}</span> }),
    helper.accessor("appliedAt", {
      header: "Applied",
      cell: ({ getValue }) => <span className="text-xs whitespace-nowrap text-muted-foreground">{formatDate(getValue(), { day: "numeric", month: "short" })}</span>,
    }),
  ]);
}

const COLUMNS_WITH_JOB = buildColumns(true);
const COLUMNS = buildColumns(false);

const MOVE_TARGETS: PipelineStage[] = ["screening", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"];

export function ApplicationsTable({
  rows,
  showJob,
  perms,
  shortlists,
  sensitiveStages,
  view,
}: {
  rows: ApplicationRow[];
  showJob: boolean;
  perms: { move: boolean; sensitive: boolean; clarify: boolean; export: boolean };
  shortlists: { id: string; name: string }[];
  sensitiveStages: PipelineStage[];
  view: "table" | "cards";
}) {
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [pending, start] = useTransition();
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");
  const router = useRouter();
  const table = useTable({ features, columns: showJob ? COLUMNS_WITH_JOB : COLUMNS, data: rows, getRowId: (r) => r.id, state: { rowSelection }, onRowSelectionChange: setRowSelection });
  const selected = Object.keys(rowSelection).filter((k) => rowSelection[k]);

  const act = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, success: string) =>
    start(async () => {
      const res = await fn();
      if (res.ok) {
        toast.success(success);
        setRowSelection({});
        router.refresh();
      } else toast.error(res.error ?? "Something went wrong.");
    });

  return (
    <div className="relative">
      {selected.length ? (
        <div role="toolbar" aria-label="Bulk actions" className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2 shadow-sm">
          <span className="text-sm font-medium">{selected.length} selected</span>
          <Button variant="ghost" size="icon-sm" aria-label="Clear selection" onClick={() => setRowSelection({})}>
            <X />
          </Button>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          {perms.move ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" disabled={pending}>
                  <MoveRight /> Move to stage
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {MOVE_TARGETS.map((s) => {
                  const locked = sensitiveStages.includes(s) && !perms.sensitive;
                  return (
                    <DropdownMenuItem key={s} disabled={locked} onSelect={() => act(async () => moveApplicationStage(selected, s), `Moved ${selected.length} to ${STAGE_LABELS[s]}`)}>
                      {STAGE_LABELS[s]}
                      {locked ? <span className="ml-auto text-xs text-muted-foreground">Recruiter only</span> : null}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {perms.move ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" disabled={pending}>
                  <ListPlus /> Add to shortlist
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {shortlists.length ? <DropdownMenuLabel>Existing shortlists</DropdownMenuLabel> : null}
                {shortlists.map((s) => (
                  <DropdownMenuItem key={s.id} onSelect={() => act(async () => addToShortlist(selected, s.id), `Added to “${s.name}”`)}>
                    {s.name}
                  </DropdownMenuItem>
                ))}
                {shortlists.length ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem onSelect={() => setNewListOpen(true)}>New shortlist…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          {perms.clarify ? (
            <Button variant="intelligence" size="sm" disabled={pending} onClick={() => act(() => bulkRequestMissingInfo(selected), "Clarification requests sent where information was missing")}>
              <MessageSquareText /> Request missing info
            </Button>
          ) : null}
          {selected.length >= 2 && selected.length <= 4 ? (
            <Button asChild variant="secondary" size="sm">
              <Link href={`/employer/candidates/compare?ids=${selected.join(",")}`}>
                <Columns3 /> Compare
              </Link>
            </Button>
          ) : null}
          {perms.export ? (
            <Button asChild variant="ghost" size="sm">
              <a href={`/employer/export/applications?ids=${selected.join(",")}`}>
                <Download /> Export CSV
              </a>
            </Button>
          ) : null}
        </div>
      ) : null}

      {view === "cards" ? (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {table.getRowModel().rows.map((row) => {
            const r = row.original;
            return (
              <li key={row.id} className={cn("rounded-xl border bg-surface p-4", row.getIsSelected() || r.markedForReview ? "border-primary" : "border-border")}>
                {r.markedForReview ? (
                  <div className="mb-2">
                    <MarkedBadge />
                  </div>
                ) : null}
                <div className="flex items-start gap-3">
                  <Checkbox aria-label={`Select ${r.candidateName}`} checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} className="mt-2" />
                  <Avatar name={r.candidateName} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/employer/candidates/${r.id}`} className="font-medium hover:text-primary hover:underline">
                      {r.candidateName}
                    </Link>
                    {r.verifiedEmployment > 0 ? <Badge tone="positive">{r.verifiedEmployment} employer verified</Badge> : null}
                    <p className="truncate text-xs text-muted-foreground">{showJob ? r.jobTitle : r.headline || r.location}</p>
                  </div>
                  <StageBadge stage={r.stage} />
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <EssentialBadge outcome={r.essential} />
                  {r.essential !== "does_not_meet" ? <ScoreMeter score={r.score} compact /> : null}
                </div>
                <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{r.firstMissing ? `Missing: ${r.firstMissing}` : r.summary}</p>
                {r.compromises[0] ? <p className="mt-1 text-xs text-warning-fg">{r.compromises[0]}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id} className="border-b border-border bg-surface-subtle text-left text-xs text-muted-foreground">
                    {hg.headers.map((h) => (
                      <th key={h.id} scope="col" className={cn("px-3 py-2.5 font-medium whitespace-nowrap", h.column.id === "select" && "w-10 pl-4")}>
                        <table.FlexRender header={h} />
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((row) => (
                  <tr
                    key={row.id}
                    data-state={row.getIsSelected() ? "selected" : undefined}
                    data-marked={row.original.markedForReview || undefined}
                    className="border-b border-border last:border-0 hover:bg-surface-subtle data-[marked]:bg-primary-soft/25 data-[state=selected]:bg-primary-soft/40"
                  >
                    {row.getAllCells().map((cell) => (
                      <td key={cell.id} className={cn("px-3 py-2.5 align-middle", cell.column.id === "select" && "pl-4")}>
                        <table.FlexRender cell={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog open={newListOpen} onOpenChange={setNewListOpen}>
        <DialogContent title="New shortlist" description={`Add ${selected.length} selected candidate${selected.length === 1 ? "" : "s"} to a new shortlist.`}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              act(async () => {
                const r = await addToShortlist(selected, null, newListName);
                if (r.ok) setNewListOpen(false);
                return r;
              }, `Created “${newListName}”`);
            }}
          >
            <Field label="Shortlist name" htmlFor="sl-name">
              <Input id="sl-name" value={newListName} onChange={(e) => setNewListName(e.target.value)} placeholder="e.g. Weekend availability — strong" autoFocus />
            </Field>
            <Button type="submit" disabled={pending || newListName.trim().length < 2}>
              Create shortlist
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
