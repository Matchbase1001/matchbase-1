import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import type { Metadata } from "next";
import Link from "next/link";
import { BusinessReviewActions } from "@/components/admin/business-review-dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { formatAbn } from "@/lib/abn/format";
import { VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import type { Organisation, VerificationStatus } from "@/lib/domain/types";
import { cn, formatDate } from "@/lib/utils";
import { requirePlatformAdmin } from "@/server/auth/session";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Business reviews" };

const FILTERS = {
  review: { label: "Needs review", statuses: ["pending_review", "restricted", "unverified"] },
  checked: { label: "ABN checked", statuses: ["abn_validated"] },
  verified: { label: "Verified", statuses: ["business_verified"] },
} satisfies Record<string, { label: string; statuses: VerificationStatus[] }>;

type FilterKey = keyof typeof FILTERS;

const QUEUE_ORDER: VerificationStatus[] = ["pending_review", "restricted", "unverified", "abn_validated", "business_verified"];

const ABR_RESULT_LABEL = { active: "Active ABN", inactive: "ABN not active", not_found: "ABN not found", unavailable: "ABR unavailable" } as const;

export default async function BusinessReviewsPage({ searchParams }: PageProps<"/admin/businesses">) {
  if (isLiveData()) return <LiveUnavailable feature="Business review" backHref="/admin" backLabel="Go back" />;
  await requirePlatformAdmin();
  const sp = await searchParams;
  const filter: FilterKey = sp.status === "checked" || sp.status === "verified" ? sp.status : "review";
  const query = (Array.isArray(sp.q) ? sp.q[0] : (sp.q ?? "")).trim().toLowerCase();
  const state = db();

  const counts = Object.fromEntries(
    Object.entries(FILTERS).map(([k, f]) => [k, state.organisations.filter((o) => (f.statuses as VerificationStatus[]).includes(verificationStatus(o))).length]),
  ) as Record<FilterKey, number>;

  const orgs = state.organisations
    .filter((o) => (FILTERS[filter].statuses as VerificationStatus[]).includes(verificationStatus(o)))
    .filter((o) => {
      if (!query) return true;
      const owner = state.members.find((member) => member.orgId === o.id && member.role === "owner");
      const ownerUser = owner ? state.users.find((user) => user.id === owner.userId) : undefined;
      const haystack = [o.name, o.legalName, o.abn, o.verification?.checkedAbn, o.verification?.application?.person?.legalName, ownerUser?.name, ownerUser?.email]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    })
    .sort((a, b) => QUEUE_ORDER.indexOf(verificationStatus(a)) - QUEUE_ORDER.indexOf(verificationStatus(b)) || a.createdAt.localeCompare(b.createdAt));

  const ownerOf = (org: Organisation) => {
    const m = state.members.find((x) => x.orgId === org.id && x.role === "owner");
    return m ? state.users.find((u) => u.id === m.userId) : undefined;
  };
  const reviewerName = (id?: string) => (id ? state.users.find((u) => u.id === id)?.name : undefined);

  return (
    <>
      <PageHeader
        title="Business reviews"
        description="Review Fully verify submissions, AI assessments and evidence. Verifying is the only way an organisation becomes a verified business (unless dual-signal auto-verify already passed). Every decision is recorded in the audit log."
      />
      <form className="mb-4 flex max-w-md gap-2" action="/admin/businesses">
        {filter !== "review" ? <input type="hidden" name="status" value={filter} /> : null}
        <input
          name="q"
          defaultValue={Array.isArray(sp.q) ? sp.q[0] : (sp.q ?? "")}
          placeholder="Search business, ABN or applicant"
          aria-label="Search verification applications"
          className="h-9 w-full rounded-md border border-border bg-surface px-3 text-sm"
        />
        <button type="submit" className="h-9 rounded-md border border-border px-3 text-sm font-medium">
          Search
        </button>
      </form>
      <nav aria-label="Review status" className="mb-6 flex flex-wrap gap-2">
        {(Object.keys(FILTERS) as FilterKey[]).map((k) => (
          <Link
            key={k}
            href={k === "review" ? "/admin/businesses" : `/admin/businesses?status=${k}`}
            aria-current={filter === k ? "page" : undefined}
            className={cn(
              "rounded-md border px-3 py-1.5 text-sm font-medium transition-colors",
              filter === k ? "border-primary bg-primary-soft/50 text-foreground" : "border-border text-muted-foreground hover:border-border-strong",
            )}
          >
            {FILTERS[k].label} <span className="tabular-nums">({counts[k]})</span>
          </Link>
        ))}
      </nav>

      {orgs.length === 0 ? (
        <EmptyState title="Nothing here" description={filter === "review" ? "No businesses are waiting for review." : "No organisations in this state."} />
      ) : (
        <ul className="space-y-4" aria-label="Organisations">
          {orgs.map((org) => {
            const status = verificationStatus(org);
            const label = VERIFICATION_LABELS[status];
            const v = org.verification;
            const owner = ownerOf(org);
            const heldElsewhere = !!v?.checkedAbn && state.organisations.some((o) => o.id !== org.id && o.abn === v.checkedAbn);
            const openJobs = state.jobs.filter((j) => j.orgId === org.id && j.status === "open").length;
            return (
              <li key={org.id}>
                <Card data-testid={`business-${org.id}`}>
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="flex flex-wrap items-center gap-2">
                        {org.name}
                        <Badge tone={label.tone}>{label.label}</Badge>
                      </CardTitle>
                      <CardDescription className="mt-1">
                        Signed up {formatDate(org.createdAt)}
                        {owner ? ` · Owner ${owner.name} (${owner.email})` : ""}
                        {openJobs ? ` · ${openJobs} open ${openJobs === 1 ? "job" : "jobs"}` : ""}
                      </CardDescription>
                    </div>
                    <BusinessReviewActions orgId={org.id} orgName={org.name} status={status} hasAbn={!!org.abn} checkedAbn={v?.checkedAbn} checkedAbnHeldElsewhere={heldElsewhere} />
                  </CardHeader>
                  <CardContent className="grid gap-6 md:grid-cols-2">
                    <dl className="grid content-start gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
                      <dt className="text-muted-foreground">Legal name</dt>
                      <dd>{org.legalName ?? "Not recorded"}</dd>
                      <dt className="text-muted-foreground">Trading name</dt>
                      <dd>{org.tradingName ?? "None"}</dd>
                      <dt className="text-muted-foreground">ABN on file</dt>
                      <dd className="font-mono">{org.abn ? formatAbn(org.abn) : "None"}</dd>
                      {v?.checkedAbn && v.checkedAbn !== org.abn ? (
                        <>
                          <dt className="text-muted-foreground">ABN at signup</dt>
                          <dd>
                            <span className="font-mono">{formatAbn(v.checkedAbn)}</span>
                            {heldElsewhere ? <span className="ml-2 text-xs text-danger-fg">Used by another organisation</span> : null}
                          </dd>
                        </>
                      ) : null}
                      <dt className="text-muted-foreground">Workplaces</dt>
                      <dd>{org.workplaces?.length ? org.workplaces.map((w) => w.label).join(", ") : "None"}</dd>
                      <dt className="text-muted-foreground">Confirmed name</dt>
                      <dd>{v?.confirmedName ? `${v.confirmedName}${v.matchKind ? ` (${v.matchKind} match)` : ""}` : "Not confirmed"}</dd>
                    </dl>
                    <div className="space-y-3 text-sm">
                      {v?.abr ? (
                        <div className="rounded-md border border-border bg-surface-subtle px-3 py-2">
                          <p className="font-medium">{ABR_RESULT_LABEL[v.abr.result]}</p>
                          {v.abr.legalName ? (
                            <p className="text-muted-foreground">
                              {v.abr.legalName}
                              {v.abr.entityType ? ` · ${v.abr.entityType}` : ""}
                              {v.abr.abnStatus ? ` · ${v.abr.abnStatus}` : ""}
                            </p>
                          ) : null}
                          {v.abr.businessNames?.length ? <p className="text-muted-foreground">Business names: {v.abr.businessNames.join(", ")}</p> : null}
                        </div>
                      ) : (
                        <p className="text-muted-foreground">No ABR check on record.</p>
                      )}
                      {v ? (
                        <p>
                          <span className="text-muted-foreground">
                            {formatDate(v.checkedAt)} · {v.source === "abr" ? "Signup check" : reviewerName(v.reviewedBy) ? `Reviewed by ${reviewerName(v.reviewedBy)}` : "Manual"}
                          </span>
                          {v.reason ? <span className="mt-0.5 block">{v.reason}</span> : null}
                        </p>
                      ) : null}
                      {v?.domainEmailVerifiedAt ? (
                        <p className="text-sm">
                          <span className="font-medium">Company email verified</span>
                          <span className="block text-muted-foreground">
                            {v.domainEmail} · {formatDate(v.domainEmailVerifiedAt)}
                          </span>
                        </p>
                      ) : null}
                      {v?.aiAssessment ? (
                        <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm" data-testid="admin-ai-assessment">
                          <p className="font-medium">
                            AI assessment · {v.aiAssessment.recommendation.replaceAll("_", " ")} · {v.aiAssessment.score}/100
                          </p>
                          <p className="text-muted-foreground">{v.aiAssessment.summary}</p>
                          {v.aiAssessment.fields.slice(0, 6).map((f) => (
                            <p key={`${f.field}-${f.status}`} className="text-xs text-muted-foreground">
                              {f.status}: {f.field} — {f.detail}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      {v?.submissions?.length ? (
                        <div className="text-sm">
                          <p className="font-medium">
                            Evidence ({v.submissions.length} submission{v.submissions.length === 1 ? "" : "s"})
                          </p>
                          <ul className="mt-1 space-y-1 text-muted-foreground">
                            {v.submissions.slice(-3).map((s) => (
                              <li key={s.id}>
                                {s.method.replaceAll("_", " ")} · {formatDate(s.submittedAt)}
                                {s.evidence.length ? ` · ${s.evidence.map((e) => e.fileName).join(", ")}` : ""}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
