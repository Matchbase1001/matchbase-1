import type { Metadata } from "next";
import { ApplicationsView } from "@/components/applications/applications-view";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";

export const metadata: Metadata = { title: "Candidates" };

export default async function CandidatesPage({ searchParams }: PageProps<"/employer/candidates">) {
  const ctx = await requireEmployer("applications:view");
  return (
    <>
      <PageHeader title="Candidates" description="Everyone who has applied to your vacancies, with live matching results. Sorted by essential outcome, then preference alignment." />
      <ApplicationsView ctx={ctx} sp={await searchParams} basePath="/employer/candidates" />
    </>
  );
}
