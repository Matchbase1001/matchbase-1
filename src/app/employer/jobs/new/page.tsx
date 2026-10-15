import type { Metadata } from "next";
import Link from "next/link";
import { NewJobWizard } from "@/components/jobs/new-job-wizard";
import { newRequirement, REQUIREMENT_TEMPLATES } from "@/components/jobs/requirement-templates";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { emptyJobDetails, jobPayBasis, jobToDetails } from "@/lib/jobs/details";
import { requireEmployer, visibleJobs } from "@/server/auth/session";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({ searchParams }: PageProps<"/employer/jobs/new">) {
  const ctx = await requireEmployer();
  if (!ctx.can("jobs:create")) return <NoAccess description="Your role can't create jobs. Ask an owner, admin or recruiter to create it." backHref="/employer/jobs" />;
  const sp = await searchParams;
  const jobs = visibleJobs(ctx);
  const source = typeof sp.from === "string" ? jobs.find((j) => j.id === sp.from) : undefined;

  const currency = jobs[0] ? jobPayBasis(jobs[0]).currency : "AUD";
  const details = source ? { ...jobToDetails(source), title: `${source.title} (copy)`, reference: "", startDate: "", deadline: "" } : emptyJobDetails(currency);
  const workRights = REQUIREMENT_TEMPLATES.find((t) => t.key === "work_rights")!;
  const requirements = source
    ? source.requirements
    : [
        newRequirement(
          workRights,
          {
            currency: details.currency,
            period: details.period,
            country: details.country,
            location: { lat: Number(details.lat), lng: Number(details.lng), label: details.locationLabel },
          },
          0,
        ),
      ];

  return (
    <>
      <PageHeader
        title="Create a job"
        description="Define the role, then what matters for it. Matching starts as soon as applications arrive."
        breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: "New job" }]}
      />
      {jobs.length && !source ? (
        <p className="mb-4 text-[13px] text-muted-foreground">
          Hiring for something similar?{" "}
          {jobs.slice(0, 3).map((j, i) => (
            <span key={j.id}>
              {i ? ", " : ""}
              <Link className="font-medium text-primary hover:underline" href={`/employer/jobs/new?from=${j.id}`}>
                copy {j.title}
              </Link>
            </span>
          ))}
        </p>
      ) : null}
      <NewJobWizard key={source?.id ?? "blank"} initialDetails={details} initialRequirements={requirements} canPublish={ctx.can("jobs:publish")} publishBlocked={!canPublishPublicly(ctx.org)} copiedFrom={source?.title} orgName={ctx.org.name} />
    </>
  );
}
