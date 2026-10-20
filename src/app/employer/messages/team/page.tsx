import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { TeamSection } from "@/components/workforce/team-section";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Team messages" };

export default async function EmployerTeamMessagesPage() {
  // Any org member can open team chat; the service re-checks active
  // employment/membership per conversation on every action.
  const ctx = await requireEmployer();
  return (
    <>
      <PageHeader
        title="Team messages"
        description="Direct messages and workplace rooms for your team. Coworker direct messages are private to their members. Hiring chats with candidates are separate."
      />
      <p className="mb-4 text-sm text-muted-foreground">
        Looking for a candidate? <Link href="/employer/messages" className="font-medium text-primary hover:underline">Hiring messages</Link> live in the Hiring workspace.
      </p>
      <TeamSection userId={ctx.user.id} />
    </>
  );
}
