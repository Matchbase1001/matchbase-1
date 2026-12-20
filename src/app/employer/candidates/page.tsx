import type { Metadata } from "next";
import { ApplicationsView } from "@/components/applications/applications-view";
import { PageHeader } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { requireEmployer } from "@/server/auth/session";
import { perfLog, perfStart } from "@/server/perf-log";

export const metadata: Metadata = { title: "Candidates" };

export default async function CandidatesPage({ searchParams }: PageProps<"/employer/candidates">) {
  const started = perfStart();
  try {
  const ctx = await requireEmployer("applications:view");
  return (
    <>
      <SectionSubnav label="Talent views" items={[{ href: "/employer/candidates", label: "Applicants" }, { href: "/employer/talent-pool", label: "Talent pool" }]} />
      <PageHeader
        eyebrow="Hiring"
        title="Who's in the pipeline"
        description="Everyone who applied — live matching, essentials first, then preference alignment."
      />
      <ApplicationsView ctx={ctx} sp={await searchParams} basePath="/employer/candidates" />
    </>
  );
  } finally {
    perfLog("page.employer.candidates", started);
  }
}
