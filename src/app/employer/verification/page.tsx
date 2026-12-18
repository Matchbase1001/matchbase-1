import { isLiveData, LiveUnavailable } from "@/components/shell/live-unavailable";
import { brand } from "@/config/brand";
import type { Metadata } from "next";
import Link from "next/link";
import { AppealForm } from "@/components/verification/appeal-form";
import { AccessRequestList } from "@/components/verification/access-requests";
import { Button } from "@/components/ui/button";
import { formatAbn } from "@/lib/abn/format";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Verify your business" };

const BENEFITS = [
  { title: "Build business credibility", body: "Establish that your organisation is a legitimate business." },
  { title: "Protect your business", body: "Prevent unauthorised individuals from impersonating your organisation." },
  { title: "Unlock active jobs", body: "Verification is required before a job can go live. Drafts stay available while you verify." },
];

export default async function EmployerVerificationPage() {
  const ctx = await requireEmployer();
  const status = verificationStatus(ctx.org);
  const verified = status === "business_verified" && !ctx.org.suspendedAt;
  const application = ctx.org.verification?.application;
  if (isLiveData() && !verified) {
    // The self-serve verification wizard still saves to demo data. Live businesses are verified by the Matchbase team.
    return (
      <div className="mx-auto max-w-3xl">
        <LiveUnavailable feature="Online business verification" backHref="/employer/dashboard" backLabel="Back to dashboard" />
        <p className="mt-4 text-center text-sm text-muted-foreground">
          To verify {ctx.org.legalName || ctx.org.name}, email {brand.supportEmail} with your ABN and your role in the business. Drafts can be saved while you wait.
        </p>
      </div>
    );
  }
  const requests =
    !isLiveData() && (ctx.member.role === "owner" || ctx.member.role === "admin")
      ? (db().organisationAccessRequests ?? []).filter((request) => request.targetOrgId === ctx.org.id && request.status === "pending")
      : [];

  return (
    <div className="mx-auto max-w-3xl">
      {verified ? (
        <header>
          <p className="text-sm font-medium text-primary">Verified organisation</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-navy">Your business is verified</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {ctx.org.legalName || ctx.org.name}
            {ctx.org.abn ? <> · ABN {formatAbn(ctx.org.abn)}</> : null}. You can publish jobs, subject to your role. Matchbase will not ask you to verify again.
          </p>
        </header>
      ) : (
        <header>
          <h1 className="text-3xl font-semibold tracking-tight text-navy">Build trust. Verify your business.</h1>
          <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
            Verify your business to establish your organisation&apos;s legitimacy and unlock the full Matchbase employer experience. Verification helps protect candidates, businesses and the Matchbase
            employment network from impersonation and fraudulent job listings.
          </p>
          <p className="mt-4 max-w-2xl rounded-xl border border-border bg-surface-subtle px-4 py-3 text-sm leading-relaxed text-navy">
            Business verification is required before you can post an active job. You can still create and save drafts before you are verified.
          </p>
        </header>
      )}

      {!verified ? (
        <>
          <ul className="mt-8 grid gap-6 sm:grid-cols-3">
            {BENEFITS.map((benefit) => (
              <li key={benefit.title}>
                <p className="text-sm font-semibold text-navy">{benefit.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{benefit.body}</p>
              </li>
            ))}
          </ul>
          <div className="mt-10 rounded-xl border border-border p-4">
            <p className="text-xs font-medium text-muted-foreground">Confirmed at signup</p>
            <p className="mt-1 text-sm font-semibold">{ctx.org.legalName || ctx.org.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {ctx.org.verification?.checkedAbn ? <>ABN {formatAbn(ctx.org.verification.checkedAbn)} was checked when this account was created. </> : null}
              This step confirms that you are authorised to represent the organisation. It does not ask for the ABN again.
            </p>
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            Status:{" "}
            {ctx.org.suspendedAt
              ? "Suspended"
              : status === "pending_review"
                ? "Pending review"
                : status === "restricted"
                  ? "Rejected"
                  : status === "abn_validated"
                    ? "ABN checked — authority still required"
                    : "Unverified"}
            .{application?.submittedAt ? " Your application is saved and can be tracked here." : application?.person ? " You can resume the application you started." : ""}
          </p>
          {ctx.org.verification?.reason ? <p className="mt-2 text-sm text-muted-foreground">{ctx.org.verification.reason}</p> : null}
          {ctx.org.suspendedAt || status === "restricted" ? <AppealForm /> : null}
          {!ctx.org.suspendedAt && status !== "pending_review" ? (
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Button asChild>
                <Link href="/employer/verification/apply">{application?.person ? "Resume verification" : "Start verification"}</Link>
              </Button>
              <Link href="/employer/verification/documents" className="text-sm font-medium text-primary hover:underline">
                Add supporting documents
              </Link>
            </div>
          ) : (
            <Link href="/employer/verification/documents" className="mt-4 inline-block text-sm font-medium text-primary hover:underline">
              Add supporting documents
            </Link>
          )}
          {status === "pending_review" ? (
            <p className="mt-6 text-sm text-muted-foreground">
              Submitted {application?.submittedAt ? new Date(application.submittedAt).toLocaleDateString("en-AU") : "recently"}. Drafts can still be saved. Active jobs open after approval.
            </p>
          ) : null}
        </>
      ) : null}

      <AccessRequestList
        requests={requests.map((request) => ({
          id: request.id,
          legalName: request.legalName,
          workEmail: request.workEmail,
          relationship: request.relationship,
        }))}
      />
    </div>
  );
}
