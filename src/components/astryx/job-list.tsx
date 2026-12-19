"use client";

import { useMemo, useState } from "react";
import NextLink from "next/link";
import { Plus, Search } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Table, pixel, proportional, useTableSortable, useTableSortableState } from "@astryxdesign/core/Table";
import type { TableColumn, TableSortComparator } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import type { JobStatus } from "@/lib/domain/types";

export type AstryxJobRow = {
  id: string;
  title: string;
  reference: string | null;
  location: string;
  type: string;
  pay: string;
  applications: number;
  newLast7d: number;
  status: JobStatus;
};

type StatusFilter = JobStatus | "all";

const STATUS: Record<JobStatus, { label: string; dot: "success" | "warning" | "neutral" | "accent" }> = {
  open: { label: "Open", dot: "success" },
  draft: { label: "Draft", dot: "accent" },
  paused: { label: "Paused", dot: "warning" },
  closed: { label: "Closed", dot: "neutral" },
};

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "draft", label: "Drafts" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];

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
        <Text color="secondary" maxLines={1}>
          {row.location}
          {row.reference ? ` · ${row.reference}` : ""}
        </Text>
      </VStack>
    ),
  },
  { key: "type", header: "Type", width: pixel(110), renderCell: (row) => <Text maxLines={1}>{row.type}</Text> },
  { key: "pay", header: "Pay", width: pixel(200), renderCell: (row) => <Text maxLines={1}>{row.pay}</Text> },
  { key: "applications", header: "Applicants", width: pixel(120), align: "end", sortable: true, renderCell: (row) => <Text>{row.applications}</Text> },
  { key: "newLast7d", header: "New (7 days)", width: pixel(130), align: "end", sortable: true, renderCell: (row) => <Text>{row.newLast7d}</Text> },
  {
    key: "status",
    header: "Status",
    width: pixel(120),
    sortable: true,
    renderCell: (row) => (
      <HStack gap={2} vAlign="center">
        <StatusDot variant={STATUS[row.status].dot} label={STATUS[row.status].label} />
        <Text>{STATUS[row.status].label}</Text>
      </HStack>
    ),
  },
];

const COMPARATORS: Partial<Record<string, TableSortComparator<AstryxJobRow>>> = {
  title: (a, b) => a.title.localeCompare(b.title),
  applications: (a, b) => a.applications - b.applications,
  newLast7d: (a, b) => a.newLast7d - b.newLast7d,
  status: (a, b) => STATUS[a.status].label.localeCompare(STATUS[b.status].label),
};

export function AstryxJobList({ rows, canCreate }: { rows: AstryxJobRow[]; canCreate: boolean }) {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");

  const count = (s: JobStatus) => rows.filter((r) => r.status === s).length;
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return rows.filter((r) => status === "all" || r.status === status).filter((r) => !term || `${r.title} ${r.location} ${r.reference ?? ""}`.toLowerCase().includes(term));
  }, [rows, status, query]);

  const { sortedData, sortConfig } = useTableSortableState<AstryxJobRow>({ data: visible, comparators: COMPARATORS });
  const sortPlugin = useTableSortable<AstryxJobRow>(sortConfig);

  return (
    <VStack padding={4} gap={8}>
      <VStack gap={6}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <StackItem size="fill">
            <VStack gap={1}>
              <Text color="secondary">Hiring · Astryx pilot</Text>
              <Heading level={1}>Jobs</Heading>
            </VStack>
          </StackItem>
          {canCreate ? <Button label="New job" variant="primary" icon={<Icon icon={Plus} size="sm" />} as={NextLink} href="/employer/jobs/new" /> : null}
        </HStack>
        <MetadataList columns="multi" orientation="vertical" label={{ position: "top" }}>
          <MetadataListItem label="Open">{count("open")}</MetadataListItem>
          <MetadataListItem label="Drafts">{count("draft")}</MetadataListItem>
          <MetadataListItem label="Paused">{count("paused")}</MetadataListItem>
          <MetadataListItem label="Closed">{count("closed")}</MetadataListItem>
        </MetadataList>
      </VStack>

      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <SegmentedControl label="Filter jobs by status" value={status} onChange={(v) => setStatus(v as StatusFilter)}>
          {FILTERS.map((f) => (
            <SegmentedControlItem key={f.value} value={f.value} label={f.label} />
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
        <Table<AstryxJobRow> data={sortedData} columns={columns} idKey="id" density="balanced" dividers="none" hasHover textOverflow="truncate" plugins={{ sort: sortPlugin }} />
      )}
    </VStack>
  );
}
