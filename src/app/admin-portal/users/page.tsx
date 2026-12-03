import type { Metadata } from "next";
import Link from "next/link";
import { FilterForm, FilterSearch, FilterSelect, Pager, PortalHeading } from "@/components/admin-portal/bits";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { accountStatus, employerOrgs, kindLabel, matchesQuery, pageOf, userKinds, userVerificationLabel, type AccountKind } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../data";

export const metadata: Metadata = { title: "Users · Admin portal" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string; status?: string; page?: string }> }) {
  const sp = await searchParams;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const type = sp.type === "candidate" || sp.type === "employer" || sp.type === "staff" ? sp.type : "";
  const status = sp.status === "active" || sp.status === "suspended" ? sp.status : "";
  const rows = state.users
    .map((user) => {
      const orgs = employerOrgs(user.id, state.organisations, state.members);
      const kinds = userKinds(user, state.candidates, state.members);
      return { user, orgs, kinds, status: accountStatus(orgs), verification: userVerificationLabel(user, state.candidates, orgs) };
    })
    .filter((row) => matchesQuery(`${row.user.name} ${row.user.email}`, sp.q ?? ""))
    .filter((row) => !type || row.kinds.includes(type as AccountKind))
    .filter((row) => !status || row.status === status)
    .sort((a, b) => b.user.createdAt.localeCompare(a.user.createdAt));
  const page = pageOf(rows, Number(sp.page ?? 1));
  const href = (next: number) => `/admin-portal/users?q=${encodeURIComponent(sp.q ?? "")}&type=${type}&status=${status}&page=${next}`;

  return (
    <div>
      <PortalHeading title="Users" description="Accounts already stored in Matchbase. Suspended means one of their organisations has a suspension date. There is no separate lock on a candidate account." />
      <FilterForm action="/admin-portal/users">
        <FilterSearch label="Search name or email" defaultValue={sp.q} />
        <FilterSelect
          name="type"
          label="Account type"
          defaultValue={type}
          options={[
            { value: "", label: "All types" },
            { value: "candidate", label: "Candidate" },
            { value: "employer", label: "Employer" },
            { value: "staff", label: "Staff" },
          ]}
        />
        <FilterSelect
          name="status"
          label="Status"
          defaultValue={status}
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
      </FilterForm>
      {page.total === 0 ? (
        <EmptyState title="No users match" description="Try another name, email, type, or status." />
      ) : (
        <div className="rounded-xl border border-border bg-surface">
          <Table>
            <THead>
              <TR>
                <TH>Name</TH>
                <TH>Email</TH>
                <TH>Account type</TH>
                <TH>Registered</TH>
                <TH>Status</TH>
                <TH>Verification</TH>
              </TR>
            </THead>
            <TBody>
              {page.rows.map((row) => (
                <TR key={row.user.id}>
                  <TD>
                    <Link href={`/admin-portal/users/${row.user.id}`} className="font-medium text-primary hover:underline">
                      {row.user.name}
                    </Link>
                  </TD>
                  <TD>{row.user.email}</TD>
                  <TD>{row.kinds.map(kindLabel).join(", ") || "No role recorded"}</TD>
                  <TD>{formatDate(row.user.createdAt)}</TD>
                  <TD>
                    <Badge tone={row.status === "suspended" ? "danger" : "neutral"}>{row.status === "suspended" ? "Suspended" : "Active"}</Badge>
                  </TD>
                  <TD>{row.verification}</TD>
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
