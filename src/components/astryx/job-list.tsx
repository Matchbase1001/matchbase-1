"use client";

import { useMemo, useState, useTransition } from "react";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { Download, ExternalLink, Plus, QrCode, Search, Share2 } from "lucide-react";
import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Table, pixel, proportional, useTableSortable, useTableSortableState } from "@astryxdesign/core/Table";
import type { TableColumn, TableSortComparator } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { useToast } from "@astryxdesign/core/Toast";
import type { JobStatus } from "@/lib/domain/types";
import { applicationLinkQr, deleteJob, setJobStatus } from "@/server/actions/jobs";
import { STATUS_FILTERS, type StatusFilter } from "./job-status-filter";
import { MatchbaseAstryxTheme } from "./matchbase-theme";

export type AstryxJobRow = {
  id: string;
  slug: string;
  title: string;
  reference: string | null;
  location: string;
  type: string;
  pay: string;
  applications: number;
  newLast7d: number;
  meets: number;
  missing: number;
  createdAt: string;
  createdLabel: string;
  status: JobStatus;
  /** Public application link, set once the job is published. */
  applyUrl: string | null;
};

export type AstryxJobPermissions = { canCreate: boolean; canEdit: boolean; canPublish: boolean; publishBlocked: boolean };

const STATUS: Record<JobStatus, { label: string; dot: "success" | "warning" | "neutral" | "accent" }> = {
  open: { label: "Open", dot: "success" },
  draft: { label: "Draft", dot: "accent" },
  paused: { label: "Paused", dot: "warning" },
  closed: { label: "Closed", dot: "neutral" },
};

const TILES: { status: JobStatus; label: string; caption: string }[] = [
  { status: "open", label: "Open", caption: "Live vacancies" },
  { status: "draft", label: "Drafts", caption: "Ready to finish" },
  { status: "paused", label: "Paused", caption: "Temporarily quiet" },
  { status: "closed", label: "Closed", caption: "Filled or ended" },
];

const COMPARATORS: Partial<Record<string, TableSortComparator<AstryxJobRow>>> = {
  title: (a, b) => a.title.localeCompare(b.title),
  applications: (a, b) => a.applications - b.applications,
  meets: (a, b) => a.meets - b.meets,
  missing: (a, b) => a.missing - b.missing,
  created: (a, b) => a.createdAt.localeCompare(b.createdAt),
  status: (a, b) => STATUS[a.status].label.localeCompare(STATUS[b.status].label),
};

export function AstryxJobList({ rows, permissions, initialStatus = "all" }: { rows: AstryxJobRow[]; permissions: AstryxJobPermissions; initialStatus?: StatusFilter }) {
  return (
    <MatchbaseAstryxTheme>
      <JobList key={initialStatus} rows={rows} permissions={permissions} initialStatus={initialStatus} />
    </MatchbaseAstryxTheme>
  );
}

function JobList({ rows, permissions, initialStatus }: { rows: AstryxJobRow[]; permissions: AstryxJobPermissions; initialStatus: StatusFilter }) {
  const router = useRouter();
  const showToast = useToast();
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<AstryxJobRow | null>(null);
  const [sharing, setSharing] = useState<AstryxJobRow | null>(null);
  const [pending, startTransition] = useTransition();

  /** Keeps the tab in the address so it survives a refresh and can be shared. */
  const chooseStatus = (next: StatusFilter) => {
    setStatus(next);
    const url = new URL(window.location.href);
    if (next === "all") url.searchParams.delete("status");
    else url.searchParams.set("status", next);
    window.history.replaceState(window.history.state, "", url);
  };

  const count = (s: StatusFilter) => (s === "all" ? rows.length : rows.filter((r) => r.status === s).length);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter((r) => status === "all" || r.status === status).filter((r) => !term || `${r.title} ${r.location} ${r.reference ?? ""}`.toLowerCase().includes(term));
  }, [rows, status, query]);

  const { sortedData, sortConfig } = useTableSortableState<AstryxJobRow>({ data: visible, comparators: COMPARATORS });
  const sortPlugin = useTableSortable<AstryxJobRow>(sortConfig);

  const run = (work: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    startTransition(async () => {
      const res = await work();
      if (!res.ok) showToast({ body: res.error ?? "That didn't work. Try again.", type: "error" });
      else {
        showToast({ body: done });
        router.refresh();
      }
    });

  const copyLink = async (row: AstryxJobRow) => {
    if (!row.applyUrl) return;
    try {
      await navigator.clipboard.writeText(row.applyUrl);
      showToast({ body: "Application link copied." });
    } catch {
      showToast({ body: `Copy this link: ${row.applyUrl}`, type: "info" });
    }
  };

  const menuFor = (row: AstryxJobRow): DropdownMenuOption[] => {
    const items: DropdownMenuOption[] = [{ label: "Open job", href: `/employer/jobs/${row.id}` }];
    if (permissions.canEdit) {
      items.push(row.status === "draft" ? { label: "Continue editing", href: `/employer/jobs/new?draft=${row.id}` } : { label: "Edit details", href: `/employer/jobs/${row.id}?tab=details` });
      items.push({ label: "Requirements", href: `/employer/jobs/${row.id}?tab=requirements` });
    }
    const statusItems: DropdownMenuOption[] = [];
    if (permissions.canPublish && row.status !== "open" && !permissions.publishBlocked)
      statusItems.push({ label: row.status === "draft" ? "Publish" : "Reopen", onClick: () => run(() => setJobStatus(row.id, "open"), "Job is open.") });
    if (permissions.canEdit && row.status === "open") statusItems.push({ label: "Pause", onClick: () => run(() => setJobStatus(row.id, "paused"), "Job paused.") });
    if (permissions.canEdit && row.status !== "closed" && row.status !== "draft") statusItems.push({ label: "Close", onClick: () => run(() => setJobStatus(row.id, "closed"), "Job closed.") });
    if (statusItems.length) items.push({ type: "divider" }, ...statusItems);
    if (permissions.canEdit) items.push({ type: "divider" }, { label: "Delete job", variant: "destructive", onClick: () => setDeleting(row) });
    return items;
  };

  const columns: TableColumn<AstryxJobRow>[] = [
    {
      key: "title",
      header: "Job",
      width: proportional(3),
      sortable: true,
      renderCell: (row) => (
        <VStack gap={0}>
          <Link as={NextLink} href={`/employer/jobs/${row.id}`}>
            {row.title}
          </Link>
          <Text color="secondary" type="supporting" maxLines={2}>
            {[row.location, row.type, row.reference ? `Ref ${row.reference}` : null].filter(Boolean).join(" · ")}
          </Text>
        </VStack>
      ),
    },
    {
      key: "status",
      header: "Status",
      width: pixel(108),
      sortable: true,
      renderCell: (row) => (
        <HStack gap={2} vAlign="center">
          <StatusDot variant={STATUS[row.status].dot} label={STATUS[row.status].label} />
          <Text>{STATUS[row.status].label}</Text>
        </HStack>
      ),
    },
    {
      key: "applications",
      header: "Applications",
      width: pixel(150),
      align: "end",
      sortable: true,
      renderCell: (row) => (
        <HStack gap={1} vAlign="center" hAlign="end">
          <Text hasTabularNumbers>{row.applications.toLocaleString()}</Text>
          {row.newLast7d ? (
            <Text color="accent" type="supporting" hasTabularNumbers>
              +{row.newLast7d}
            </Text>
          ) : null}
        </HStack>
      ),
    },
    { key: "meets", header: "Meets", width: pixel(100), align: "end", sortable: true, renderCell: (row) => <Text hasTabularNumbers>{row.meets.toLocaleString()}</Text> },
    { key: "missing", header: "Missing", width: pixel(108), align: "end", sortable: true, renderCell: (row) => <Text hasTabularNumbers>{row.missing.toLocaleString()}</Text> },
    { key: "pay", header: "Pay", width: pixel(190), renderCell: (row) => <Text maxLines={1}>{row.pay}</Text> },
    { key: "created", header: "Created", width: pixel(124), sortable: true, renderCell: (row) => <Text color="secondary">{row.createdLabel}</Text> },
    {
      key: "actions",
      header: "",
      width: pixel(96),
      align: "end",
      renderCell: (row) => (
        <HStack gap={1} vAlign="center" hAlign="end">
          {row.applyUrl ? (
            <IconButton label={`Share ${row.title}`} tooltip="Share application link" icon={<Icon icon={Share2} size="sm" />} variant="ghost" size="sm" onClick={() => setSharing(row)} />
          ) : null}
          <MoreMenu label={`Actions for ${row.title}`} items={menuFor(row)} alignment="end" isDisabled={pending} />
        </HStack>
      ),
    },
  ];

  return (
    <VStack padding={4} gap={8}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        <StackItem size="fill">
          <VStack gap={1}>
            <Text color="accent" weight="medium">
              Hiring
            </Text>
            <Heading level={1}>Jobs</Heading>
            <Text color="secondary">Open roles, drafts waiting to publish, and live matching outcomes in one place.</Text>
          </VStack>
        </StackItem>
        {permissions.canCreate ? <Button label="New job" variant="primary" icon={<Icon icon={Plus} size="sm" />} as={NextLink} href="/employer/jobs/new" /> : null}
      </HStack>

      <Grid columns={{ minWidth: 200, max: 4 }} gap={4}>
        {TILES.map((tile) => (
          <Card key={tile.status} padding={4}>
            <VStack gap={1}>
              <Text color="secondary">{tile.label}</Text>
              <Text type="display-3" hasTabularNumbers>
                {count(tile.status)}
              </Text>
              <Text color="secondary" type="supporting">
                {tile.caption}
              </Text>
            </VStack>
          </Card>
        ))}
      </Grid>

      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <SegmentedControl label="Filter jobs by status" value={status} onChange={(v) => chooseStatus(v as StatusFilter)}>
          {STATUS_FILTERS.map((f) => (
            <SegmentedControlItem key={f.value} value={f.value} label={`${f.label} ${count(f.value)}`} />
          ))}
        </SegmentedControl>
        <VStack width={300}>
          <TextInput label="Search jobs" isLabelHidden value={query} onChange={setQuery} placeholder="Search title, location or reference…" startIcon={<Icon icon={Search} size="sm" />} />
        </VStack>
      </HStack>

      {sortedData.length === 0 ? (
        <EmptyState
          title={rows.length === 0 ? "No jobs yet" : "No matching jobs"}
          description={rows.length === 0 ? "Create a job to start receiving applications." : "No job matches this status and search."}
        />
      ) : (
        <Card padding={0}>
          <Table<AstryxJobRow> data={sortedData} columns={columns} idKey="id" density="balanced" hasHover textOverflow="wrap" plugins={{ sort: sortPlugin }} />
        </Card>
      )}

      <ShareDialog row={sharing} onClose={() => setSharing(null)} onCopy={copyLink} />

      <AlertDialog
        isOpen={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.title ?? "this job"}?`}
        description="This permanently removes the job and its applications, questions and interviews. Closing it keeps the history instead."
        actionLabel="Delete job"
        isActionLoading={pending}
        onAction={() => {
          const row = deleting;
          if (!row) return;
          run(() => deleteJob(row.id), "Job deleted.");
          setDeleting(null);
        }}
      />
    </VStack>
  );
}

/** Copy, preview and QR code for a published job's public application link. */
function ShareDialog({ row, onClose, onCopy }: { row: AstryxJobRow | null; onClose: () => void; onCopy: (row: AstryxJobRow) => Promise<void> }) {
  const showToast = useToast();
  const [qr, setQr] = useState<{ jobId: string; dataUrl: string } | null>(null);
  const [loading, startLoading] = useTransition();
  const qrForRow = row && qr?.jobId === row.id ? qr.dataUrl : null;

  return (
    <Dialog isOpen={!!row} onOpenChange={(open) => !open && onClose()} width={440} padding={0}>
      {row ? (
        <VStack gap={5} padding={6}>
          <DialogHeader title="Share this job" subtitle={row.title} onOpenChange={(open) => !open && onClose()} />
          <VStack gap={5}>
            <Text color="secondary">Candidates open this link, then sign in or create an account to apply.</Text>
            <TextInput label="Application link" value={row.applyUrl ?? ""} onChange={() => undefined} isReadOnly />
            <HStack gap={2} wrap="wrap">
              <Button label="Copy link" variant="primary" onClick={() => void onCopy(row)} />
              <Button label="Preview" variant="secondary" icon={<Icon icon={ExternalLink} size="sm" />} as={NextLink} href={`/apply/${row.slug}`} target="_blank" />
              <Button
                label={qrForRow ? "QR code ready" : "Generate QR code"}
                variant="secondary"
                icon={<Icon icon={QrCode} size="sm" />}
                isLoading={loading}
                isDisabled={!!qrForRow}
                onClick={() =>
                  startLoading(async () => {
                    const res = await applicationLinkQr(row.id);
                    if (res.ok && res.data) setQr({ jobId: row.id, dataUrl: res.data.dataUrl });
                    else showToast({ body: res.ok ? "The QR code couldn't be made." : res.error, type: "error" });
                  })
                }
              />
            </HStack>
            {qrForRow ? (
              <HStack gap={4} vAlign="center">
                <Thumbnail src={qrForRow} alt="QR code for the public application link" label={`${row.slug}-qr.png`} />
                <Link href={qrForRow} download={`${row.slug}-qr.png`}>
                  <HStack gap={1} vAlign="center">
                    <Icon icon={Download} size="sm" />
                    Download QR code
                  </HStack>
                </Link>
              </HStack>
            ) : null}
          </VStack>
        </VStack>
      ) : null}
    </Dialog>
  );
}
