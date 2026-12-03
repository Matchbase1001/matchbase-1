import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm, FilterSearch, Pager, PortalHeading } from "@/components/admin-portal/bits";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { matchesQuery, pageOf } from "@/lib/admin-portal/view";
import { formatDateTime } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Audit log · Admin portal" };

function targetHref(type: string, id: string): string | null {
  if (type === "organisation") return `/admin-portal/employers/${id}`;
  if (type === "candidate") return `/admin-portal/candidates/${id}`;
  if (type === "job") return `/admin-portal/jobs/${id}`;
  if (type === "user") return `/admin-portal/users/${id}`;
  return null;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const sp = await searchParams;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const rows = [...state.auditLogs]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((entry) => matchesQuery(`${entry.action} ${entry.targetType} ${entry.detail ?? ""}`, sp.q ?? ""));
  const page = pageOf(rows, Number(sp.page ?? 1));
  const href = (next: number) => `/admin-portal/audit?q=${encodeURIComponent(sp.q ?? "")}&page=${next}`;

  return (
    <div>
      <PortalHeading title="Audit log" description="Existing audit records. New listing, verification, and evidence decisions from this portal are written here. The log cannot be edited." />
      <FilterForm action="/admin-portal/audit">
        <FilterSearch label="Search action or detail" defaultValue={sp.q} />
      </FilterForm>
      {page.total === 0 ? (
        <EmptyState title="No audit records match" />
      ) : (
        <div className="rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Actor</TH>
                <TH>Action</TH>
                <TH>Target</TH>
                <TH>Detail</TH>
              </TR>
            </THead>
            <TBody>
              {page.rows.map((entry) => {
                const actor = entry.actorId === "system" ? undefined : state.users.find((user) => user.id === entry.actorId);
                const hrefTarget = targetHref(entry.targetType, entry.targetId);
                return (
                  <TR key={entry.id}>
                    <TD>{formatDateTime(entry.at)}</TD>
                    <TD>{actor ? actor.name : entry.actorId}</TD>
                    <TD>{entry.action}</TD>
                    <TD>{hrefTarget ? <Link href={hrefTarget} className="text-primary hover:underline">{entry.targetType}</Link> : entry.targetType}</TD>
                    <TD className="max-w-sm whitespace-normal">{entry.detail || "—"}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
      )}
      <Pager page={page.page} pages={page.pages} total={page.total} href={href} />
    </div>
  );
}
