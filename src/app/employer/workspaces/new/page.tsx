import type { Metadata } from "next";
import { WorkspaceCreateWizard } from "@/components/workforce/workspace-create-wizard";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Create a workspace" };

export default async function NewWorkspacePage() {
  const ctx = await requireEmployer();
  return <WorkspaceCreateWizard firstWorkspace={!ctx.org.workplaces?.length} />;
}
