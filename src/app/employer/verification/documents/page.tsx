import type { Metadata } from "next";
import Link from "next/link";
import { FullyVerifyWizard } from "@/components/verification/fully-verify-wizard";
import { formatAbn } from "@/lib/abn/format";
import { VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { latestSubmission } from "@/lib/verification/assess";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Supporting documents" };

/** Existing evidence pack. It does not approve the business by itself. */
export default async function VerificationDocumentsPage() {
  const ctx = await requireEmployer();
  const status = verificationStatus(ctx.org);
  const label = VERIFICATION_LABELS[status];
  const verification = ctx.org.verification;
  const latest = latestSubmission(ctx.org)?.aiAssessment ?? verification?.aiAssessment;

  return (
    <div className="max-w-3xl">
      <Link href="/employer/verification" className="text-sm text-primary hover:underline">
        Back to Verify
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-navy">Supporting documents</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Uploads and a company email can support a review. They do not verify the business on their own. An assessment is a flag for a reviewer, not an approval.
        {ctx.org.abn || verification?.checkedAbn ? <> ABN {formatAbn(ctx.org.abn ?? verification?.checkedAbn ?? "")}.</> : null}
      </p>
      <div className="mt-6">
        <FullyVerifyWizard
          status={status}
          statusLabel={label.label}
          statusDescription={label.description}
          orgName={ctx.org.name}
          legalName={ctx.org.legalName}
          checkedAbn={ctx.org.abn ?? verification?.checkedAbn}
          domainEmailVerified={!!verification?.domainEmailVerifiedAt}
          domainEmail={verification?.domainEmail}
          latestAssessment={latest}
          alreadyVerified={status === "business_verified"}
        />
      </div>
    </div>
  );
}
