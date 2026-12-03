import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm, FilterSearch, FilterSelect, Pager, PortalHeading } from "@/components/admin-portal/bits";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { businessStatusLabel, matchesQuery, pageOf } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Employers · Admin portal" };

export default async function EmployersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const status = sp.status ?? "";
  const rows = state.organisations
    .map((org) => {
      const ownerMember = state.members.find((member) => member.orgId === org.id && member.role === "owner");
      const owner = ownerMember ? state.users.find((user) => user.id === ownerMember.userId) : undefined;
      return { org, owner, verification: verificationStatus(org) };
    })
    .filter((row) => matchesQuery(`${row.org.name} ${row.org.abn ?? ""} ${row.org.legalName ?? ""} ${row.owner?.name ?? ""} ${row.owner?.email ?? ""}`, sp.q ?? ""))
    .filter((row) => !status || row.verification === status || (status === "suspended" && row.org.suspendedAt))
    .sort((a, b) => b.org.createdAt.localeCompare(a.org.createdAt));
  const page = pageOf(rows, Number(sp.page ?? 1));
  const href = (next: number) => `/admin-portal/employers?q=${encodeURIComponent(sp.q ?? "")}&status=${status}&page=${next}`;

  return (
    <div>
      <PortalHeading title="Employers" description="Organisations and the owner account recorded at registration. Business details come from the existing organisation record." />
      <FilterForm action="/admin-portal/employers">
        <FilterSearch label="Search business, ABN, or owner" defaultValue={sp.q} />
        <FilterSelect
          name="status"
          label="Verification"
          defaultValue={status}
          options={[
            { value: "", label: "All" },
            { value: "unverified", label: "Unverified" },
            { value: "pending_review", label: "Pending review" },
            { value: "abn_validated", label: "ABN checked" },
            { value: "business_verified", label: "Business verified" },
            { value: "restricted", label: "Restricted" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
      </FilterForm>
      {page.total === 0 ? (
        <EmptyState title="No employers match" />
      ) : (
        <div className="rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <TR>
                <TH>Business</TH>
                <TH>Owner</TH>
                <TH>ABN</TH>
                <TH>Registered</TH>
                <TH>Status</TH>
              </TR>
            </THead>
            <TBody>
              {page.rows.map((row) => (
                <TR key={row.org.id}>
                  <TD>
                    <Link href={`/admin-portal/employers/${row.org.id}`} className="font-medium text-primary hover:underline">{row.org.name}</Link>
                  </TD>
                  <TD>{row.owner ? `${row.owner.name} · ${row.owner.email}` : "No owner recorded"}</TD>
                  <TD>{row.org.abn || row.org.verification?.checkedAbn || "Not stored"}</TD>
                  <TD>{formatDate(row.org.createdAt)}</TD>
                  <TD>
                    <Badge tone={row.org.suspendedAt ? "danger" : "neutral"}>{row.org.suspendedAt ? "Suspended" : businessStatusLabel(row.org)}</Badge>
                  </TD>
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
