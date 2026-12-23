import type { Metadata } from "next";
import { RecordEnquiryCard, RecordEnquiryUnavailable } from "@/components/workforce/record-enquiry-card";
import { TeamSection } from "@/components/workforce/team-section";
import { ENQUIRY_ABOUT_LABEL } from "@/lib/workforce/record-enquiry";
import { requireEmployer } from "@/server/auth/session";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { loadAuthorisedRecordEnquiry } from "@/server/queries/record-enquiry";

export const metadata: Metadata = { title: "Team messages" };

export default async function EmployerTeamMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    conversationId?: string;
    employeeId?: string;
    about?: string;
    aboutId?: string;
  }>;
}) {
  // Any org member can open team chat; the service re-checks active
  // employment/membership per conversation on every action.
  const ctx = await requireEmployer();
  const manage = await loadManageWorkspace(ctx.org);
  const sp = await searchParams;
  const wantsEnquiry = !!(sp.about && sp.aboutId);
  const enquiry = wantsEnquiry
    ? await loadAuthorisedRecordEnquiry({
        actorUserId: ctx.user.id,
        side: "employer",
        orgId: ctx.org.id,
        permissions: ctx.access.permissions,
        isOrgMember: true,
        about: sp.about,
        aboutId: sp.aboutId,
      })
    : null;

  const preferOpenUserId = enquiry?.ok ? enquiry.preferOpenUserId : undefined;
  const employeeId = enquiry?.ok ? enquiry.card.employeeId || sp.employeeId : sp.employeeId;

  return (
    <div className="-mx-4 -mt-6 -mb-20 flex h-[calc(100dvh-3.5rem-5rem)] flex-col sm:-mx-6 md:h-[calc(100dvh-3.5rem)] lg:-mx-8">
      {enquiry?.ok ? (
        <RecordEnquiryCard card={enquiry.card} recipientName={enquiry.recipient?.name} />
      ) : wantsEnquiry ? (
        <RecordEnquiryUnavailable
          aboutLabel={sp.about && sp.about in ENQUIRY_ABOUT_LABEL ? ENQUIRY_ABOUT_LABEL[sp.about as keyof typeof ENQUIRY_ABOUT_LABEL] : undefined}
        />
      ) : null}

      <div className="min-h-0 flex-1">
        <TeamSection
          userId={ctx.user.id}
          orgId={ctx.org.id}
          conversationId={sp.conversationId}
          employeeId={employeeId}
          workplaceId={manage.workplace?.id}
          preferOpenUserId={preferOpenUserId}
          layout="page"
        />
      </div>
    </div>
  );
}
