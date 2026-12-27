"use client";

import { useState, useTransition } from "react";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CircleAlert, CircleDashed, Columns3, Download, Flag, LayoutGrid, ListPlus, MessageSquareText, MoveRight, Rows3, CalendarPlus, MailCheck } from "lucide-react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Selector } from "@astryxdesign/core/Selector";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, TableSelectionToolbar, pixel, proportional, useTableSelection, useTableSelectionState } from "@astryxdesign/core/Table";
import type { TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useToast } from "@astryxdesign/core/Toast";
import { EssentialBadge, ScoreMeter, StageBadge } from "@/components/matching/status";
import { SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import type { PipelineStage } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";
import { addToShortlist, bulkRequestMissingInfo, listMatchingApplicationIds, moveApplicationStage } from "@/server/actions/applications";
import { inviteToBookInterview } from "@/server/actions/interview-booking";
import { closeWithKindMessage } from "@/server/actions/closure";
import type { ApplicationRow } from "@/server/queries/applications";
import { MatchbaseAstryxTheme } from "./matchbase-theme";

/** ApplicationRow as a plain object type, which Astryx's Table requires. */
export type AstryxApplicationRow = { [K in keyof ApplicationRow]: ApplicationRow[K] };

/** A filter tab that is a link, so filters stay in the address and render on the server. */
export interface AstryxLinkTab {
  value: string;
  label: string;
  /** Left out where a number would mislead (the ranked "Ready for interview" pool). */
  count?: number;
  href: string;
}

export interface AstryxUrlFilter {
  param: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  resetParams?: string[];
}

export interface AstryxApplicationsProps {
  rows: AstryxApplicationRow[];
  showJob: boolean;
  perms: { move: boolean; sensitive: boolean; clarify: boolean; export: boolean };
  shortlists: { id: string; name: string }[];
  sensitiveStages: PipelineStage[];
  view: "table" | "cards";
  viewHrefs: { table: string; cards: string };
  ready: boolean;
  outcomeTabs: AstryxLinkTab[];
  outcomeValue: string;
  stageTabs: AstryxLinkTab[];
  stageValue: string;
  filters: AstryxUrlFilter[];
  query: string;
  clearHref: string;
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  /** Address of a page, with `__PAGE__` where the page number goes. */
  pageHref: string;
  exportHref: string | null;
  /** Set on a job's own applicant list, so "select all matching" stays in that job. */
  scopeJobId?: string;
}

/** Applications sent per request when a bulk action covers more than one page. */
const BULK_CHUNK = 200;

const MOVE_TARGETS: PipelineStage[] = ["screening", "ready_for_review", "shortlisted", "interview", "offer", "hired", "closed"];
/** Selector options can't use an empty value, so "any" options use this one. */
const ANY = "__any";

export function AstryxApplications(props: AstryxApplicationsProps) {
  return (
    <MatchbaseAstryxTheme>
      <Applications {...props} />
    </MatchbaseAstryxTheme>
  );
}

function Applications(props: AstryxApplicationsProps) {
  const { rows, showJob, perms, shortlists, sensitiveStages, view } = props;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const showToast = useToast();
  const [navigating, startNavigation] = useTransition();
  const [pending, startAction] = useTransition();
  const [query, setQuery] = useState(props.query);
  const [selectedKeys, setPageSelection] = useState<Set<string>>(new Set());
  /** Every application matching the filters, once "Select all matching" is used. */
  const [allMatching, setAllMatching] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const setSelectedKeys = (next: Set<string> | ((prev: Set<string>) => Set<string>)) => {
    setAllMatching(null);
    setPageSelection(next);
  };
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  const { selectionConfig, selectionState } = useTableSelectionState<AstryxApplicationRow>({ data: rows, idKey: "id", selectedKeys, setSelectedKeys });
  const selectionPlugin = useTableSelection<AstryxApplicationRow>({ ...selectionConfig, getRowLabel: (row) => row.candidateName });
  const selected = allMatching ?? [...selectedKeys];
  const wholePageSelected = rows.length > 0 && rows.every((r) => selectedKeys.has(r.id));

  const selectAllMatching = () =>
    startAction(async () => {
      const res = await listMatchingApplicationIds(searchParams.toString(), props.scopeJobId);
      if (!res.ok || !res.data) {
        showToast({ body: res.ok ? "Something went wrong." : res.error, type: "error" });
        return;
      }
      setAllMatching(res.data.ids);
      if (res.data.total > res.data.ids.length) showToast({ body: `Selected the first ${res.data.ids.length.toLocaleString()} of ${res.data.total.toLocaleString()}. Narrow the filters to reach the rest.` });
    });

  /** Runs a bulk action over the selection in batches, so thousands of applicants never ride on one request. */
  const actInBatches = (work: (ids: string[]) => Promise<{ ok: boolean; error?: string }>, done: (n: number) => string) =>
    startAction(async () => {
      const ids = selected;
      let finished = 0;
      setProgress(ids.length > BULK_CHUNK ? { done: 0, total: ids.length } : null);
      try {
        for (let i = 0; i < ids.length; i += BULK_CHUNK) {
          const chunk = ids.slice(i, i + BULK_CHUNK);
          const res = await work(chunk);
          if (!res.ok) {
            showToast({ body: `${res.error ?? "Something went wrong."}${finished ? ` ${finished.toLocaleString()} were already done.` : ""}`, type: "error" });
            router.refresh();
            return;
          }
          finished += chunk.length;
          if (ids.length > BULK_CHUNK) setProgress({ done: finished, total: ids.length });
        }
        showToast({ body: done(finished) });
        setSelectedKeys(new Set());
        router.refresh();
      } finally {
        setProgress(null);
      }
    });

  /** Same rules as the old UrlSelect: change one param, drop the ones it invalidates. */
  const pushParams = (patch: Record<string, string | undefined>, reset: string[] = []) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    for (const p of reset) next.delete(p);
    const s = next.toString();
    startNavigation(() => router.push(s ? `${pathname}?${s}` : pathname, { scroll: false }));
  };

  const act = (work: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    startAction(async () => {
      const res = await work();
      if (res.ok) {
        showToast({ body: done });
        setSelectedKeys(new Set());
        router.refresh();
      } else showToast({ body: res.error ?? "Something went wrong.", type: "error" });
    });

  const moveItems: DropdownMenuOption[] = MOVE_TARGETS.map((s) => {
    const locked = sensitiveStages.includes(s) && !perms.sensitive;
    return {
      label: STAGE_LABELS[s],
      isDisabled: locked,
      description: locked ? "Recruiter only" : undefined,
      onClick: () => actInBatches((ids) => moveApplicationStage(ids, s), (n) => `Moved ${n.toLocaleString()} to ${STAGE_LABELS[s]}`),
    };
  });
  const shortlistItems: DropdownMenuOption[] = [
    ...(shortlists.length
      ? [
          {
            type: "section" as const,
            title: "Existing shortlists",
            items: shortlists.map((s) => ({ label: s.name, onClick: () => act(() => addToShortlist(selected, s.id), `Added to “${s.name}”`) })),
          },
          { type: "divider" as const },
        ]
      : []),
    { label: "New shortlist…", onClick: () => setNewListOpen(true) },
  ];

  const columns: TableColumn<AstryxApplicationRow>[] = [
    {
      key: "candidateName",
      header: "Candidate",
      width: proportional(4),
      renderCell: (r) => (
        <HStack gap={3} vAlign="center">
          <Avatar name={r.candidateName} src={r.photoUrl} size="sm" tooltip={false} />
          <StackItem size="fill">
            <VStack gap={0.5}>
              <Link as={NextLink} href={`/employer/candidates/${r.id}`}>
                {r.candidateName}
              </Link>
              <Text color="secondary" type="supporting" maxLines={1}>
                {showJob ? `${r.jobTitle} · ` : ""}
                {r.location}
              </Text>
              {r.markedForReview || r.verifiedEmployment > 0 ? (
                <HStack gap={1} vAlign="center" wrap="wrap">
                  {r.markedForReview ? <Badge variant="blue" icon={<Icon icon={Flag} size="sm" />} label="Marked for review" /> : null}
                  {r.verifiedEmployment > 0 ? <Badge variant="success" label={`${r.verifiedEmployment} employer verified`} /> : null}
              {r.rosterFit != null && r.rosterFit >= 50 ? <Badge variant="info" label={`Roster fit ${r.rosterFit}%`} /> : null}
                </HStack>
              ) : null}
            </VStack>
          </StackItem>
        </HStack>
      ),
    },
    { key: "essential", header: "Essentials", width: pixel(150), renderCell: (r) => <EssentialBadge outcome={r.essential} /> },
    {
      key: "score",
      header: "Preference",
      width: pixel(150),
      renderCell: (r) => (r.essential === "does_not_meet" ? <Text color="secondary">—</Text> : <ScoreMeter score={r.score} coverage={r.coverage} compact />),
    },
    {
      key: "missingCount",
      header: "Missing information",
      width: proportional(3),
      renderCell: (r) =>
        r.missingCount ? (
          <VStack gap={0.5}>
            <HStack gap={1} vAlign="center">
              <Icon icon={CircleDashed} size="sm" color="warning" />
              <Text weight="medium" type="supporting">
                {r.missingCount} item{r.missingCount > 1 ? "s" : ""}
              </Text>
              {r.pendingClarifications ? <Badge variant="warning" label="Asked" /> : null}
            </HStack>
            <Text color="secondary" type="supporting" maxLines={1}>
              {r.firstMissing}
            </Text>
          </VStack>
        ) : (
          <Text color="secondary" type="supporting">
            None
          </Text>
        ),
    },
    { key: "stage", header: "Stage", width: pixel(160), renderCell: (r) => <StageBadge stage={r.stage} /> },
    {
      key: "source",
      header: "Source",
      width: pixel(120),
      renderCell: (r) => (
        <Text color="secondary" type="supporting">
          {SOURCE_CHANNEL_LABELS[r.source]}
        </Text>
      ),
    },
    {
      key: "appliedAt",
      header: "Applied",
      width: pixel(96),
      renderCell: (r) => (
        <Text color="secondary" type="supporting">
          {formatDate(r.appliedAt, { day: "numeric", month: "short" })}
        </Text>
      ),
    },
  ];

  const first = props.total ? (props.page - 1) * props.pageSize + 1 : 0;
  const last = Math.min(props.page * props.pageSize, props.total);

  return (
    <VStack gap={5}>
      {props.ready ? (
        <Banner
          status="info"
          title="Full eligible pool"
          description="Role-fit applicants still before interview or offer, ranked after duplicates, work rights, availability, and remaining essentials. Preference scores are alignment — not hiring probability. Applicants already at interview, offer, hired or closed are left out of this view. The hiring team makes every decision."
          collapsible={false}
        />
      ) : null}

      <TabList value={props.outcomeValue} onChange={() => undefined} hasDivider role="navigation">
        {props.outcomeTabs.map((t) => (
          <Tab key={t.value} value={t.value} label={t.label} href={t.href} as={NextLink} endContent={t.count === undefined ? undefined : <CountText value={t.count} />} />
        ))}
      </TabList>

      <div data-testid="stage-tabs">
        <TabList value={props.stageValue} onChange={() => undefined} size="sm" role="navigation">
          {props.stageTabs.map((t) => (
            <Tab key={t.value} value={t.value} label={t.label} href={t.href} as={NextLink} endContent={t.count === undefined ? undefined : <CountText value={t.count} />} />
          ))}
        </TabList>
      </div>

      <HStack gap={2} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <TextInput
            type="search"
            label="Search applicants"
            isLabelHidden
            startIcon="search"
            placeholder="Search by name, skill, suburb… then press Enter"
            value={query}
            onChange={setQuery}
            onEnter={() => pushParams({ q: query.trim() || undefined }, ["page"])}
            hasClear
            isLoading={navigating}
          />
        </StackItem>
        {props.filters.map((f) => (
          <Selector
            key={f.param}
            label={f.label}
            isLabelHidden
            variant="secondary"
            value={f.value || ANY}
            options={f.options.map((o) => ({ value: o.value || ANY, label: o.label }))}
            onChange={(v) => pushParams({ [f.param]: v && v !== ANY ? v : undefined }, f.resetParams)}
            isDisabled={navigating}
          />
        ))}
        <HStack gap={0.5} vAlign="center">
          <IconButton
            label="Table view"
            icon={<Icon icon={Rows3} size="sm" />}
            variant={view === "table" ? "secondary" : "ghost"}
            as={NextLink}
            href={props.viewHrefs.table}
            aria-current={view === "table" ? "true" : undefined}
          />
          <IconButton
            label="Card view"
            icon={<Icon icon={LayoutGrid} size="sm" />}
            variant={view === "cards" ? "secondary" : "ghost"}
            as={NextLink}
            href={props.viewHrefs.cards}
            aria-current={view === "cards" ? "true" : undefined}
          />
        </HStack>
      </HStack>

      {selectionState.hasSelection ? (
        <Card padding={2}>
          <TableSelectionToolbar
            selection={selectionState}
            clearLabel="Clear selection"
            startContent={
              <>
                {perms.move ? <DropdownMenu button={{ label: "Move to stage", icon: <Icon icon={MoveRight} size="sm" />, isDisabled: pending }} items={moveItems} /> : null}
                {perms.move ? <DropdownMenu button={{ label: "Add to shortlist", icon: <Icon icon={ListPlus} size="sm" />, isDisabled: pending }} items={shortlistItems} /> : null}
                {perms.clarify ? (
                  <Button
                    label="Request missing info"
                    variant="secondary"
                    icon={<Icon icon={MessageSquareText} size="sm" />}
                    isDisabled={pending}
                    onClick={() => actInBatches((ids) => bulkRequestMissingInfo(ids), () => "Clarification requests sent where information was missing")}
                  />
                ) : null}
                {perms.move ? (
                  <Button
                    label="Close with a kind message"
                    variant="secondary"
                    icon={<Icon icon={MailCheck} size="sm" />}
                    isDisabled={pending}
                    onClick={() => {
                      if (!window.confirm(`Close ${selected.length.toLocaleString()} application${selected.length === 1 ? "" : "s"} and send each person a polite message that they won't be taken further this time?`)) return;
                      actInBatches((ids) => closeWithKindMessage({ applicationIds: ids }), (n) => `Closed ${n.toLocaleString()} with a kind message`);
                    }}
                  />
                ) : null}
                {perms.move ? (
                  <Button
                    label="Invite to book interview"
                    variant="secondary"
                    icon={<Icon icon={CalendarPlus} size="sm" />}
                    isDisabled={pending}
                    onClick={() => actInBatches((ids) => inviteToBookInterview({ applicationIds: ids }), (n) => `Sent ${n.toLocaleString()} interview booking link${n === 1 ? "" : "s"}`)}
                  />
                ) : null}
                {selected.length >= 2 && selected.length <= 4 ? (
                  <Button label="Compare" variant="secondary" icon={<Icon icon={Columns3} size="sm" />} as={NextLink} href={`/employer/candidates/compare?ids=${selected.join(",")}`} />
                ) : null}
                {perms.export ? (
                  <Button
                    label="Export CSV"
                    variant="ghost"
                    icon={<Icon icon={Download} size="sm" />}
                    as="a"
                    href={allMatching && props.exportHref ? props.exportHref : `/employer/export/applications?ids=${selected.join(",")}`}
                  />
                ) : null}
              </>
            }
          />
          {perms.move && wholePageSelected && props.total > rows.length ? (
            <HStack gap={2} vAlign="center" wrap="wrap">
              {allMatching ? (
                <Text>All {allMatching.length.toLocaleString()} matching applicants are selected.</Text>
              ) : (
                <>
                  <Text>All {rows.length} on this page are selected.</Text>
                  <Button label={`Select all ${props.total.toLocaleString()} matching`} variant="ghost" isDisabled={pending} onClick={selectAllMatching} />
                </>
              )}
            </HStack>
          ) : null}
          {progress ? (
            <Text color="secondary">
              Working… {progress.done.toLocaleString()} of {progress.total.toLocaleString()} done. Keep this page open.
            </Text>
          ) : null}
        </Card>
      ) : null}

      {props.total === 0 ? (
        <Card padding={8}>
          <EmptyState
            title="No applicants match these filters"
            description="Try clearing a filter or widening your search."
            actions={<Button label="Clear filters" variant="secondary" as={NextLink} href={props.clearHref} />}
          />
        </Card>
      ) : view === "cards" ? (
        <Grid columns={{ minWidth: 300, max: 3 }} gap={3}>
          {rows.map((r) => (
            <ApplicantCard
              key={r.id}
              row={r}
              showJob={showJob}
              isSelected={selectedKeys.has(r.id)}
              onSelect={(on) =>
                setSelectedKeys((prev) => {
                  const next = new Set(prev);
                  if (on) next.add(r.id);
                  else next.delete(r.id);
                  return next;
                })
              }
            />
          ))}
        </Grid>
      ) : (
        <Card padding={0}>
          <Table data={rows} columns={columns} idKey="id" density="balanced" hasHover textOverflow="wrap" plugins={{ selection: selectionPlugin }} />
        </Card>
      )}

      {props.total ? (
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <Text color="secondary">
              Showing {first.toLocaleString()}–{last.toLocaleString()} of {props.total.toLocaleString()}
              {props.exportHref ? (
                <>
                  {" · "}
                  <Link href={props.exportHref}>Export all {props.total.toLocaleString()} as CSV</Link>
                </>
              ) : null}
            </Text>
          </StackItem>
          {props.pages > 1 ? (
            <Pagination
              page={props.page}
              totalPages={props.pages}
              pageSize={props.pageSize}
              totalItems={props.total}
              variant="compact"
              getPageHref={(p) => props.pageHref.replace("__PAGE__", String(p))}
              as={NextLink}
              onChange={() => undefined}
            />
          ) : null}
        </HStack>
      ) : null}

      <Dialog isOpen={newListOpen} onOpenChange={setNewListOpen} width={440} padding={0}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act(async () => {
              const r = await addToShortlist(selected, null, newListName);
              if (r.ok) setNewListOpen(false);
              return r;
            }, `Created “${newListName}”`);
          }}
        >
          <VStack gap={5} padding={6}>
            <DialogHeader title="New shortlist" subtitle={`Add ${selected.length} selected candidate${selected.length === 1 ? "" : "s"} to a new shortlist.`} onOpenChange={setNewListOpen} />
            <TextInput label="Shortlist name" value={newListName} onChange={setNewListName} placeholder="e.g. Weekend availability — strong" hasAutoFocus />
            <HStack gap={2} hAlign="end">
              <Button label="Cancel" variant="ghost" onClick={() => setNewListOpen(false)} />
              <Button label="Create shortlist" variant="primary" type="submit" isDisabled={pending || newListName.trim().length < 2} />
            </HStack>
          </VStack>
        </form>
      </Dialog>
    </VStack>
  );
}

function CountText({ value }: { value: number }) {
  return (
    <Text color="secondary" type="supporting" hasTabularNumbers>
      {" "}
      {value.toLocaleString()}
    </Text>
  );
}

function ApplicantCard({ row: r, showJob, isSelected, onSelect }: { row: AstryxApplicationRow; showJob: boolean; isSelected: boolean; onSelect: (on: boolean) => void }) {
  return (
    <Card padding={4}>
      <VStack gap={3}>
        {r.markedForReview ? <Badge variant="blue" icon={<Icon icon={Flag} size="sm" />} label="Marked for review" /> : null}
        <HStack gap={3} vAlign="start">
          <CheckboxInput label={`Select ${r.candidateName}`} isLabelHidden value={isSelected} onChange={onSelect} />
          <Avatar name={r.candidateName} src={r.photoUrl} size="sm" tooltip={false} />
          <StackItem size="fill">
            <VStack gap={0.5}>
              <Link as={NextLink} href={`/employer/candidates/${r.id}`}>
                {r.candidateName}
              </Link>
              <Text color="secondary" type="supporting" maxLines={1}>
                {showJob ? r.jobTitle : r.headline || r.location}
              </Text>
              {r.verifiedEmployment > 0 ? <Badge variant="success" label={`${r.verifiedEmployment} employer verified`} /> : null}
            </VStack>
          </StackItem>
          <StageBadge stage={r.stage} />
        </HStack>
        <HStack gap={2} vAlign="center" hAlign="between">
          <EssentialBadge outcome={r.essential} />
          {r.essential !== "does_not_meet" ? <ScoreMeter score={r.score} compact /> : null}
        </HStack>
        <Text color="secondary" type="supporting" maxLines={2}>
          {r.firstMissing ? `Missing: ${r.firstMissing}` : r.summary}
        </Text>
        {r.compromises[0] ? (
          <HStack gap={1} vAlign="start">
            <Icon icon={CircleAlert} size="sm" color="warning" />
            <Text type="supporting">{r.compromises[0]}</Text>
          </HStack>
        ) : null}
      </VStack>
    </Card>
  );
}
