import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { brand } from "@/config/brand";
import { LockNowButton } from "@/components/access/passcode-prompt";
import { sensitiveAreaBlock } from "@/components/access/sensitive-area-gate";
import { ChangePlanButton, MockCancelButton, PortalButton } from "@/components/billing/billing-actions";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Progress } from "@/components/ui/primitives";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DEFAULT_PLANS, FEATURE_LABELS } from "@/lib/billing/plans";
import type { FeatureKey, SubscriptionPlan } from "@/lib/domain/types";
import { cn, formatDate, formatNumber } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { dataMode, getHiringRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { billingMode } from "@/server/services/billing";

export const metadata: Metadata = { title: "Billing" };

const STATUS_TONE = { active: "positive", trialing: "primary", past_due: "warning", canceled: "neutral" } as const;
const STATUS_LABEL = { active: "Active", trialing: "Trial", past_due: "Payment overdue", canceled: "Cancelled" } as const;

function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
}

function UsageRow({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const ratio = limit ? used / limit : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span>{label}</span>
        <span className={cn("tabular-nums", ratio >= 1 ? "font-medium text-danger-fg" : "text-muted-foreground")}>
          {formatNumber(used)} {limit === null ? "· unlimited" : `of ${formatNumber(limit)}`}
        </span>
      </div>
      {limit !== null ? <Progress value={Math.min(100, ratio * 100)} tone={ratio >= 1 ? "danger" : ratio >= 0.8 ? "warning" : "primary"} label={`${label} usage`} /> : null}
    </div>
  );
}

export default async function BillingPage({ searchParams }: PageProps<"/employer/billing">) {
  const ctx = await requireEmployer();
  const blocked = await sensitiveAreaBlock(ctx, "billing", "Only people whose permission set includes billing can view plans and invoices. Ask your account owner.");
  if (blocked) return blocked;
  const sp = await searchParams;
  const live = dataMode() === "supabase";
  const state = live ? null : db();
  const canManage = ctx.can("billing:manage");
  const mode = billingMode();
  const sub = ctx.subscription;
  const current = ctx.plan;

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
  const hiring = live ? getHiringRepo() : null;
  const liveJobs = hiring ? await hiring.listJobs(ctx.org.id) : [];
  const liveApplications = hiring ? await hiring.listApplications(ctx.org.id) : [];
  const usage = {
    activeJobs: live ? liveJobs.filter((j) => j.status === "open").length : state!.jobs.filter((j) => j.orgId === ctx.org.id && j.status === "open").length,
    applicationsPerMonth: live
      ? liveApplications.filter((a) => Date.parse(a.appliedAt) >= monthStart).length
      : state!.applications.filter((a) => a.orgId === ctx.org.id && Date.parse(a.appliedAt) >= monthStart).length,
    seats: live
      ? ctx.memberships.filter((row) => row.org.id === ctx.org.id).length
      : state!.members.filter((m) => m.orgId === ctx.org.id).length + state!.orgInvitations.filter((i) => i.orgId === ctx.org.id && i.status === "pending").length,
  };
  const invoices = live ? [] : state!.invoices.filter((i) => i.orgId === ctx.org.id).slice(0, 12);
  const plans = live ? DEFAULT_PLANS : state!.plans;
  const allFeatures = Object.keys(FEATURE_LABELS) as FeatureKey[];

  function overages(plan: SubscriptionPlan): string[] {
    const out: string[] = [];
    if (plan.limits.activeJobs !== null && usage.activeJobs > plan.limits.activeJobs)
      out.push(`You have ${usage.activeJobs} open jobs; ${plan.name} allows ${plan.limits.activeJobs}. Existing jobs stay open, but you can't publish more until you're under the limit.`);
    if (plan.limits.seats !== null && usage.seats > plan.limits.seats)
      out.push(`You have ${usage.seats} seats in use; ${plan.name} allows ${plan.limits.seats}. Nobody is removed, but you can't invite more.`);
    if (plan.limits.applicationsPerMonth !== null && usage.applicationsPerMonth > plan.limits.applicationsPerMonth)
      out.push(
        `You've received ${formatNumber(usage.applicationsPerMonth)} applications this month; ${plan.name} allows ${formatNumber(plan.limits.applicationsPerMonth)}. Jobs will stop accepting new applications until next month.`,
      );
    const lost = current.features.filter((f) => !plan.features.includes(f));
    if (lost.length) out.push(`You'll lose access to: ${lost.map((f) => FEATURE_LABELS[f]).join(", ")}. Saved data is kept.`);
    return out;
  }

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Plans & billing"
        description="Employers pay for the plan. Candidates never pay to create a profile or apply."
        actions={<LockNowButton />}
      />

      {sp.checkout === "success" ? (
        <p className="mb-6 text-sm text-muted-foreground">Stripe checkout finished. Your plan updates once Stripe confirms the subscription. Refresh in a moment if it hasn&apos;t changed yet.</p>
      ) : sp.checkout === "cancelled" ? (
        <p className="mb-6 text-sm text-muted-foreground">Checkout was cancelled. Your plan hasn&apos;t changed.</p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardDescription>Current plan</CardDescription>
              <CardTitle className="mt-1 text-2xl">{current.name}</CardTitle>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone={STATUS_TONE[sub.status]}>{STATUS_LABEL[sub.status]}</Badge>
              {sub.provider === "stripe" ? <Badge tone="outline">Billed via Stripe</Badge> : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {current.priceMonthly === null ? "Custom pricing" : current.priceMonthly === 0 ? "No charge" : `${money(current.priceMonthly, current.currency)} per month`}
              {current.id !== "free" ? (sub.cancelAtPeriodEnd ? ` · ends ${formatDate(sub.currentPeriodEnd)}, then moves to Free` : ` · renews ${formatDate(sub.currentPeriodEnd)}`) : null}
            </p>
            {sub.status === "past_due" ? (
              <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-fg">
                The last payment failed. Paid features remain available during a grace period — update the payment method to avoid interruption.
              </p>
            ) : null}
            {sub.planId !== current.id ? (
              <p className="rounded-lg bg-warning-bg px-3 py-2 text-sm text-warning-fg">This subscription isn&apos;t granting access right now, so Free plan limits apply.</p>
            ) : null}
            {canManage ? (
              <div className="flex flex-wrap gap-2">
                {mode === "stripe" && sub.stripeCustomerId ? <PortalButton /> : null}
                {mode === "mock" && current.id !== "free" ? <MockCancelButton cancelAtPeriodEnd={sub.cancelAtPeriodEnd} periodEnd={formatDate(sub.currentPeriodEnd)} /> : null}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Your permission set doesn&apos;t include changing the plan.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>Limits are enforced on the server when jobs are published, applications arrive and people are invited.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <UsageRow label="Open jobs" used={usage.activeJobs} limit={current.limits.activeJobs} />
            <UsageRow label="Applications this month" used={usage.applicationsPerMonth} limit={current.limits.applicationsPerMonth} />
            <UsageRow label="Team seats (incl. pending invites)" used={usage.seats} limit={current.limits.seats} />
          </CardContent>
        </Card>
      </div>

      <h2 className="mt-10 mb-4 text-lg font-semibold">Plans</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => {
          const isCurrent = plan.id === current.id;
          const direction = (plan.priceMonthly ?? Infinity) > (current.priceMonthly ?? Infinity) ? "upgrade" : "downgrade";
          return (
            <Card key={plan.id} className={cn("flex flex-col", isCurrent && "border-primary ring-1 ring-primary")}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{plan.name}</CardTitle>
                  {isCurrent ? <Badge tone="primary">Current</Badge> : null}
                </div>
                <p className="mt-2 text-2xl font-semibold tabular-nums">
                  {plan.priceMonthly === null ? "Custom" : money(plan.priceMonthly, plan.currency)}
                  {plan.priceMonthly ? <span className="text-sm font-normal text-muted-foreground"> /month</span> : null}
                </p>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="flex-1 space-y-1.5 text-sm">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-positive-fg" aria-hidden />
                      {h}
                    </li>
                  ))}
                </ul>
                {canManage && !isCurrent ? (
                  plan.id === "enterprise" ? (
                    <a
                      href={`mailto:${brand.supportEmail}?subject=${encodeURIComponent(`Enterprise plan for ${ctx.org.name}`)}`}
                      className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-border text-sm font-medium hover:bg-surface-subtle"
                    >
                      Contact sales
                    </a>
                  ) : (
                    <ChangePlanButton planId={plan.id} planName={plan.name} direction={direction} mode={mode} warnings={direction === "downgrade" ? overages(plan) : []} />
                  )
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Feature comparison</CardTitle>
          <CardDescription>Prices and limits are initial plan settings and may change.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-0 pb-2">
          <Table>
            <THead>
              <TR>
                <TH className="pl-5">Feature</TH>
                {plans.map((p) => (
                  <TH key={p.id} className="text-center last:pr-5">
                    {p.name}
                  </TH>
                ))}
              </TR>
            </THead>
            <TBody>
              {allFeatures.map((f) => (
                <TR key={f}>
                  <TD className="pl-5 text-[13px]">{FEATURE_LABELS[f]}</TD>
                  {plans.map((p) => (
                    <TD key={p.id} className="text-center last:pr-5">
                      {p.features.includes(f) ? (
                        <Check className="mx-auto size-4 text-positive-fg" aria-label="Included" />
                      ) : (
                        <Minus className="mx-auto size-4 text-muted-foreground" aria-label="Not included" />
                      )}
                    </TD>
                  ))}
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>

      {canManage ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Invoices</CardTitle>
            <CardDescription>{mode === "stripe" ? "Invoices recorded from Stripe. Download receipts from the Stripe billing portal." : "Invoices for this organisation."}</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            {invoices.length ? (
              <Table>
                <THead>
                  <TR>
                    <TH className="pl-5">Period</TH>
                    <TH>Issued</TH>
                    <TH>Amount</TH>
                    <TH>Status</TH>
                    <TH className="pr-5">Source</TH>
                  </TR>
                </THead>
                <TBody>
                  {invoices.map((inv) => (
                    <TR key={inv.id}>
                      <TD className="pl-5 text-[13px]">{inv.periodLabel}</TD>
                      <TD className="text-[13px] text-muted-foreground">{formatDate(inv.issuedAt)}</TD>
                      <TD className="text-[13px] tabular-nums">{money(inv.amount, inv.currency)}</TD>
                      <TD>
                        <Badge tone={inv.status === "paid" ? "positive" : inv.status === "open" ? "warning" : "neutral"}>
                          {inv.status === "paid" ? "Paid" : inv.status === "open" ? "Open" : "Void"}
                        </Badge>
                      </TD>
                      <TD className="pr-5">
                        {inv.provider === "stripe" ? <Badge tone="outline">Stripe</Badge> : null}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <p className="px-5 pb-4 text-sm text-muted-foreground">No invoices yet.</p>
            )}
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
