import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm, FilterSearch, FilterSelect, Pager, PortalHeading } from "@/components/admin-portal/bits";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { matchesQuery, pageOf } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Jobs · Admin portal" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const status = sp.status ?? "";
  const rows = state.jobs
    .map((job) => {
      const org = state.organisations.find((item) => item.id === job.orgId);
      const applications = state.applications.filter((application) => application.jobId === job.id).length;
      return { job, org, applications };
    })
    .filter((row) => matchesQuery(`${row.job.title} ${row.org?.name ?? ""} ${row.job.location.city}`, sp.q ?? ""))
    .filter((row) => !status || row.job.status === status)
    .sort((a, b) => b.job.createdAt.localeCompare(a.job.createdAt));
  const page = pageOf(rows, Number(sp.page ?? 1));
  const href = (next: number) => `/admin-portal/jobs?q=${encodeURIComponent(sp.q ?? "")}&status=${status}&page=${next}`;

  return (
    <div>
      <PortalHeading title="Jobs" description="Listings already stored on Matchbase. There is no report field on a job, so report status is not shown." />
      <FilterForm action="/admin-portal/jobs">
        <FilterSearch label="Search title, business, or city" defaultValue={sp.q} />
        <FilterSelect
          name="status"
          label="Listing status"
          defaultValue={status}
          options={[
            { value: "", label: "All statuses" },
            { value: "open", label: "Open" },
            { value: "paused", label: "Paused" },
            { value: "closed", label: "Closed" },
            { value: "draft", label: "Draft" },
          ]}
        />
      </FilterForm>
      {page.total === 0 ? (
        <EmptyState title="No jobs match" />
      ) : (
        <div className="rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <TR>
                <TH>Title</TH>
                <TH>Employer</TH>
                <TH>Location</TH>
                <TH>Status</TH>
                <TH>Created</TH>
                <TH>Applications</TH>
              </TR>
            </THead>
            <TBody>
              {page.rows.map((row) => (
                <TR key={row.job.id}>
                  <TD>
                    <Link href={`/admin-portal/jobs/${row.job.id}`} className="font-medium text-primary hover:underline">{row.job.title}</Link>
                  </TD>
                  <TD>{row.org ? <Link href={`/admin-portal/employers/${row.org.id}`} className="hover:underline">{row.org.name}</Link> : "Unknown"}</TD>
                  <TD>{row.job.location.city}</TD>
                  <TD>{row.job.status}</TD>
                  <TD>{formatDate(row.job.createdAt)}</TD>
                  <TD>{row.applications}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}
      <Pager page={page.page} pages={page.pages} total={page.total} href={href} />
    </div>
  );
}
