import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { TeamSection } from "@/components/workforce/team-section";
import { requireEmployer } from "@/server/auth/session";
import { employerTimesheetsHref } from "@/lib/workforce/workplace-hrefs";
import Link from "next/link";

export const metadata: Metadata = { title: "Team messages" };

const ABOUT_LABEL: Record<string, string> = {
  timesheet: "timesheet",
  shift: "shift",
  payslip: "payslip",
  correction: "correction",
};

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
  const sp = await searchParams;
  const aboutKind = sp.about && ABOUT_LABEL[sp.about] ? ABOUT_LABEL[sp.about] : null;
  return (
    <>
      <PageHeader
        eyebrow="Workplace"
        title="Team messages"
        description="Direct messages and workplace rooms. Candidate threads stay in Hiring → Messages."
      />

      {aboutKind && sp.aboutId ? (
        <div
          className="mb-4 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-4 py-3 text-[13px] text-[#172b4d] dark:border-border dark:bg-surface-subtle dark:text-foreground"
          role="status"
        >
          <p className="font-medium">Question about this {aboutKind}</p>
          <p className="mt-0.5 text-[#6b7785]">
            This conversation is private. Approving or rejecting the {aboutKind} stays on its own screen — chat does not
            change approval state.
          </p>
          {sp.about === "timesheet" ? (
            <p className="mt-2">
              <Link
                href={employerTimesheetsHref({ employeeId: sp.employeeId, timesheetId: sp.aboutId })}
                className="font-medium text-[#0052cc] hover:underline dark:text-primary"
              >
                Return to timesheet
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}

      <TeamSection userId={ctx.user.id} orgId={ctx.org.id} conversationId={sp.conversationId} employeeId={sp.employeeId} />
    </>
  );
}
