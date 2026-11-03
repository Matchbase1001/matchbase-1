import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { TeamSection } from "@/components/workforce/team-section";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Team messages" };

export default async function EmployerTeamMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ conversationId?: string; employeeId?: string }>;
}) {
  // Any org member can open team chat; the service re-checks active
  // employment/membership per conversation on every action.
  const ctx = await requireEmployer();
  const sp = await searchParams;
  return (
    <>
      <PageHeader
        eyebrow="Workplace"
        title="Team messages"
        description="Direct messages and workplace rooms. Candidate threads stay in Hiring → Messages."
      />

      <TeamSection userId={ctx.user.id} orgId={ctx.org.id} conversationId={sp.conversationId} employeeId={sp.employeeId} />
    </>
  );
}
