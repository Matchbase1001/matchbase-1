import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { accountStatus, businessStatusLabel, employerOrgs, identityLabel, kindLabel, userKinds } from "@/lib/admin-portal/view";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../../data";

export const metadata: Metadata = { title: "User · Admin portal" };

export default async function UserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const user = state.users.find((item) => item.id === id);
  if (!user) notFound();
  const orgs = employerOrgs(user.id, state.organisations, state.members);
  const profile = state.candidates.find((candidate) => candidate.id === user.candidateId || candidate.userId === user.id);
  const kinds = userKinds(user, state.candidates, state.members);
  const status = accountStatus(orgs);

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/admin-portal/users" className="hover:underline">Users</Link>
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">{user.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{user.email}</p>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Account type</dt>
          <dd>{kinds.map(kindLabel).join(", ") || "No role recorded"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Registered</dt>
          <dd>{formatDate(user.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Status</dt>
          <dd><Badge tone={status === "suspended" ? "danger" : "neutral"}>{status === "suspended" ? "Suspended" : "Active"}</Badge></dd>
        </div>
      </dl>
      {profile ? (
        <p className="text-sm">
          Candidate profile: <Link href={`/admin-portal/candidates/${profile.id}`} className="text-primary hover:underline">{profile.fullName}</Link>
          <span className="ml-2 text-muted-foreground">{identityLabel(profile)}</span>
        </p>
      ) : null}
      {orgs.length ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold">Organisations</h2>
          <ul className="space-y-2 text-sm">
            {orgs.map((org) => (
              <li key={org.id}>
                <Link href={`/admin-portal/employers/${org.id}`} className="text-primary hover:underline">{org.name}</Link>
                <span className="ml-2 text-muted-foreground">{businessStatusLabel(org)}{org.suspendedAt ? " · Suspended" : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
