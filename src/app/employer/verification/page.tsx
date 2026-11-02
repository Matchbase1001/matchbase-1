import type { Metadata } from "next";
import Link from "next/link";
import { FullyVerifyWizard } from "@/components/verification/fully-verify-wizard";
import { PageHeader } from "@/components/ui/misc";
import { VERIFICATION_LABELS, verificationStatus } from "@/lib/abn/legitimacy";
import { formatAbn } from "@/lib/abn/format";
import { requireEmployer } from "@/server/auth/session";
import { latestSubmission } from "@/lib/verification/assess";

export const metadata: Metadata = { title: "Fully verify your account" };

export default async function EmployerVerificationPage() {
  const ctx = await requireEmployer();
  const status = verificationStatus(ctx.org);
  const label = VERIFICATION_LABELS[status];
  const v = ctx.org.verification;
  const latest = latestSubmission(ctx.org)?.aiAssessment ?? v?.aiAssessment;

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Prove you're the business"
        description="ABN is step one. Documents, company email, or a reviewer finish Fully verify so you can publish publicly."
        actions={
          <Link href="/employer/settings#business" className="text-sm font-medium text-primary hover:underline">
            Business details
          </Link>
        }
      />
      <div className="mb-4 max-w-3xl text-sm text-muted-foreground">
        <p>
          Organisation <span className="font-medium text-foreground">{ctx.org.name}</span>
          {ctx.org.legalName ? <> · Legal name {ctx.org.legalName}</> : null}
          {v?.checkedAbn || ctx.org.abn ? (
            <>
              {" "}
              · ABN <span className="font-mono">{formatAbn(ctx.org.abn ?? v?.checkedAbn ?? "")}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="max-w-3xl">
        <FullyVerifyWizard
          status={status}
          statusLabel={label.label}
          statusDescription={label.description}
          orgName={ctx.org.name}
          legalName={ctx.org.legalName}
          checkedAbn={ctx.org.abn ?? v?.checkedAbn}
          domainEmailVerified={!!v?.domainEmailVerifiedAt}
          domainEmail={v?.domainEmail}
          latestAssessment={latest}
          alreadyVerified={status === "business_verified"}
        />
      </div>
    </>
  );
}
