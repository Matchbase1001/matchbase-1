import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, MessagesSquare } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { SidebarHero } from "@/components/shell/app-page";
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
        title="Talk to the floor"
        description="Direct messages and workplace rooms for your team. Coworker DMs stay private to their members."
      />

      <SidebarHero>
        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <MessagesSquare className="size-5 text-sidebar-muted" aria-hidden />
              <span className="text-sm font-medium text-sidebar-muted">Team channels</span>
            </div>
            <p className="mt-2 text-lg font-semibold tracking-tight sm:text-xl">Shift chat stays here — candidate threads live in Hiring.</p>
            <p className="mt-1 max-w-xl text-sm text-sidebar-muted">
              Ping cover, share floor notes, or open a room. Looking for an applicant? Jump to hiring messages.
            </p>
          </div>
          <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
            <Link href="/employer/messages">
              Hiring messages
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </SidebarHero>

      <TeamSection userId={ctx.user.id} conversationId={sp.conversationId} employeeId={sp.employeeId} />
    </>
  );
}
