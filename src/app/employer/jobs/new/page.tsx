import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { NewJobWizard } from "@/components/jobs/new-job-wizard";
import { newRequirement, REQUIREMENT_TEMPLATES } from "@/components/jobs/requirement-templates";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import { canPublishPublicly } from "@/lib/abn/legitimacy";
import { emptyJobDetails, jobPayBasis, jobToDetails } from "@/lib/jobs/details";
import { UNTITLED_DRAFT } from "@/lib/jobs/schema";
import { presetKeysForOrg } from "@/lib/jobs/presets";
import { dataMode } from "@/server/db";
import { requireEmployer } from "@/server/auth/session";
import { listOrgJobs } from "@/server/queries/hiring-data";

export const metadata: Metadata = { title: "New job" };

export default async function NewJobPage({ searchParams }: PageProps<"/employer/jobs/new">) {
  const ctx = await requireEmployer();
  const sp = await searchParams;
  const jobs = await listOrgJobs(ctx);

  const draft = typeof sp.draft === "string" ? jobs.find((j) => j.id === sp.draft) : undefined;
  if (typeof sp.draft === "string") {
    if (!draft) notFound();
    if (draft.status !== "draft") redirect(`/employer/jobs/${draft.id}`);
    if (!ctx.can("jobs:edit")) return <NoAccess description="Your role can't edit jobs. Ask an owner, admin or recruiter to finish this draft." backHref="/employer/jobs?status=draft" />;
    const details = jobToDetails(draft);
    return (
      <>
        <PageHeader
          eyebrow="Hiring"
          title="Finish your draft"
          description={
            canPublishPublicly(ctx.org)
              ? "Pick up where you left off. Save at any step, or post it as an active job when it's ready."
              : "Pick up where you left off and save this draft. Business verification is required before it can be posted as an active job."
          }
          breadcrumbs={[{ label: "Jobs", href: "/employer/jobs" }, { label: "Drafts", href: "/employer/jobs?status=draft" }, { label: draft.title }]}
        />
        <NewJobWizard
          key={draft.id}
          draftId={draft.id}
          initialDetails={{ ...details, title: draft.title === UNTITLED_DRAFT ? "" : details.title }}
          initialRequirements={draft.requirements}
          initialQuestions={draft.questions}
          canPublish={ctx.can("jobs:publish")}
          publishBlocked={!canPublishPublicly(ctx.org)}
          orgName={ctx.org.name}
        />
      </>
    );
  }

  if (!ctx.can("jobs:create")) return <NoAccess description="Your role can't create jobs. Ask an owner, admin or recruiter to create it." backHref="/employer/jobs" />;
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
        eyebrow="Hiring"
        title="Shape the role"
        description={
          canPublishPublicly(ctx.org)
            ? "Define the job, then what matters for it. Matching starts as soon as applications arrive."
            : "Define the job and save it as a draft. Business verification is required before it can be posted as an active job."
        }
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
      <NewJobWizard
        key={source?.id ?? "blank"}
        initialDetails={details}
        initialRequirements={requirements}
        initialQuestions={source?.questions}
        canPublish={ctx.can("jobs:publish")}
        publishBlocked={!canPublishPublicly(ctx.org)}
        copiedFrom={source?.title}
        orgName={ctx.org.name}
        presetKeys={source ? [] : presetKeysForOrg(ctx.org.id, dataMode() === "demo")}
      />
    </>
  );
}
