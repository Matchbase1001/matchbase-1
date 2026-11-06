import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { wf } from "@/server/services/workforce";

export const metadata: Metadata = { title: "Search" };

export default async function EmployerSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireEmployer();
  const q = ((await searchParams).q ?? "").trim().toLowerCase();
  if (dataMode() !== "demo") {
    return (
      <PageHeader
        title="Search"
        description="People, shifts, and requests are not available from this data mode yet. This page does not show an empty result as if nothing matched."
      />
    );
  }
  const state = wf();
  const people = q
    ? (state.employees ?? [])
        .filter((e) => e.orgId === ctx.org.id && (e.fullName.toLowerCase().includes(q) || e.roleTitle.toLowerCase().includes(q)))
        .slice(0, 8)
    : [];
  const shifts = q
    ? (state.shiftDemands ?? [])
        .filter((s) => s.orgId === ctx.org.id && (s.roleTitle.toLowerCase().includes(q) || s.workplaceLabel.toLowerCase().includes(q)))
        .slice(0, 8)
    : [];
  const requests = q
    ? [...(state.shiftSwapRequests ?? []), ...(state.extraHoursRequests ?? [])]
        .filter((r) => r.orgId === ctx.org.id && `${r.status}`.toLowerCase().includes(q))
        .slice(0, 8)
    : [];
  return (
    <div className="space-y-4">
      <PageHeader title="Search" description="People, shifts, and requests in this organisation. Pay amounts are not included in these results." />
      {!q ? <p className="text-sm text-muted-foreground">Type a name, role, location, or request.</p> : null}
      {q && !people.length && !shifts.length && !requests.length ? (
        <p className="text-sm">Nothing matched. Try the person’s name, the role, or the location.</p>
      ) : null}
      {people.length ? (
        <section>
          <h2 className="text-sm font-semibold">People</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {people.map((person) => (
              <li key={person.id}>
                <Link className="text-primary hover:underline" href={`/employer/employees/${person.id}`}>
                  {person.fullName}
                </Link>
                <span className="text-muted-foreground"> · {person.roleTitle}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {shifts.length ? (
        <section>
          <h2 className="text-sm font-semibold">Shifts</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {shifts.map((shift) => (
              <li key={shift.id}>
                <Link className="text-primary hover:underline" href={`/employer/roster?shiftId=${shift.id}&workplaceId=${shift.workplaceId}`}>
                  {shift.roleTitle}
                </Link>
                <span className="text-muted-foreground"> · {shift.workplaceLabel}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {requests.length ? (
        <section>
          <h2 className="text-sm font-semibold">Requests</h2>
          <ul className="mt-1 space-y-1 text-sm">
            {requests.map((request) => (
              <li key={request.id}>
                <Link className="text-primary hover:underline" href="/employer/requests?tab=workplace">
                  {"fromEmployeeId" in request ? "Shift swap" : "Extra hours"}
                </Link>
                <span className="text-muted-foreground"> · {request.status.replaceAll("_", " ")}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
