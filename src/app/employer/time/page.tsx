import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Time & attendance" };

export default async function TimeAttendancePage() {
  const ctx = await requireEmployer();
  const canApprove = ctx.can("timesheets:approve");
  const canCreate = ctx.can("timesheets:create");
  return (
    <div className="space-y-4">
      <PageHeader
        title="Time & attendance"
        description="Attendance, timesheets, and corrections stay here. Payroll preparation uses the approved hours; it is a separate destination."
      />
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link href="/employer/roster">Attendance on the schedule</Link>
        </Button>
        {canApprove ? (
          <Button asChild size="sm" variant="secondary">
            <Link href="/employer/time/review">Timesheets needing approval</Link>
          </Button>
        ) : null}
        {canCreate && !canApprove ? (
          <Button asChild size="sm" variant="secondary">
            <Link href="/employer/time/review">My timesheets</Link>
          </Button>
        ) : null}
        <Button asChild size="sm" variant="secondary">
          <Link href="/employer/requests?tab=workplace">Corrections and requests</Link>
        </Button>
      </div>
    </div>
  );
}
