import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm, FilterSearch, Pager, PortalHeading } from "@/components/admin-portal/bits";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { identityLabel, matchesQuery, pageOf } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Candidates · Admin portal" };

export default async function CandidatesPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const sp = await searchParams;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const rows = state.candidates
    .filter((candidate) => !candidate.applicantOnly)
    .filter((candidate) => matchesQuery(`${candidate.fullName} ${candidate.email} ${candidate.headline} ${candidate.skills.join(" ")} ${candidate.location.city}`, sp.q ?? ""))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const page = pageOf(rows, Number(sp.page ?? 1));
  const href = (next: number) => `/admin-portal/candidates?q=${encodeURIComponent(sp.q ?? "")}&page=${next}`;

  return (
    <div>
      <PortalHeading title="Candidates" description="Candidate profiles already on Matchbase. Import-only applicants without a reusable profile are not listed here." />
      <FilterForm action="/admin-portal/candidates">
        <FilterSearch label="Search name, email, skill, or city" defaultValue={sp.q} />
      </FilterForm>
      {page.total === 0 ? (
        <EmptyState title="No candidates match" />
      ) : (
        <div className="rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Email</TH>
                <TH>Location</TH>
                <TH>Verification</TH>
                <TH>Registered</TH>
              </TR>
            </THead>
            <TBody>
              {page.rows.map((candidate) => (
                <TR key={candidate.id}>
                  <TD>
                    <Link href={`/admin-portal/candidates/${candidate.id}`} className="font-medium text-primary hover:underline">
                      {candidate.fullName}
                    </Link>
                  </TD>
                  <TD>{candidate.email}</TD>
                  <TD>{candidate.location.city}</TD>
                  <TD>{identityLabel(candidate)}</TD>
                  <TD>{formatDate(candidate.createdAt)}</TD>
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
