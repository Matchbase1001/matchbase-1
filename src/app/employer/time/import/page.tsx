import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/misc";
import { StaffImportPanel } from "@/components/workforce/staff-import-panel";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Import staff" };

export default async function StaffImportPage() {
  await requireEmployer("employees:edit");
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Time & pay"
        title="Import staff"
        description="Add a whole team from one spreadsheet. Each person is linked to their Matchbase account the first time they sign in with the same email, and can then clock in at the venue."
      />
      <StaffImportPanel />
    </div>
  );
}
