import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BusinessWizard } from "@/components/verification/business-wizard";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Business verification" };

export default async function BusinessVerificationApplyPage() {
  const ctx = await requireEmployer();
  if (ctx.org.suspendedAt || verificationStatus(ctx.org) === "business_verified") redirect("/employer/verification");
  if (verificationStatus(ctx.org) === "pending_review" && ctx.org.verification?.application?.submittedAt) redirect("/employer/verification");
  const abr = ctx.org.verification?.abr;
  return (
    <BusinessWizard
      initial={ctx.org.verification?.application}
      business={{
        legalName: abr?.legalName ?? ctx.org.legalName ?? ctx.org.name,
        abn: ctx.org.verification?.checkedAbn ?? "",
        abnStatus: abr?.abnStatus,
        entityType: abr?.entityType,
      }}
    />
  );
}
