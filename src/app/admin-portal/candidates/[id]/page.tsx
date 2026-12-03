import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { identityLabel } from "@/lib/admin-portal/view";
import { VERIFICATION_LABEL, verificationStatus } from "@/lib/profile/passport";
import { summariseAvailability } from "@/lib/domain/time";
import { formatDate } from "@/lib/utils";
import { PortalUnavailable, portalRecords, requirePortalReady } from "../../data";

export const metadata: Metadata = { title: "Candidate · Admin portal" };

export default async function CandidateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requirePortalReady();
  const state = portalRecords();
  if (!state) return <PortalUnavailable />;
  const candidate = state.candidates.find((item) => item.id === id);
  if (!candidate || candidate.applicantOnly) notFound();
  const applications = state.applications.filter((application) => application.candidateId === candidate.id);

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link href="/admin-portal/candidates" className="hover:underline">Candidates</Link>
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-navy">{candidate.fullName}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{candidate.headline}</p>
      </div>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Contact</h2>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Email</dt><dd>{candidate.email}</dd></div>
          <div><dt className="text-muted-foreground">Phone</dt><dd>{candidate.phone || "Not stored"}</dd></div>
          <div><dt className="text-muted-foreground">Location</dt><dd>{candidate.location.city}, {candidate.location.country}</dd></div>
          <div><dt className="text-muted-foreground">Identity</dt><dd>{identityLabel(candidate)}</dd></div>
        </dl>
        {candidate.summary ? <p className="mt-3 text-sm text-muted-foreground">{candidate.summary}</p> : null}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Skills and qualifications</h2>
        <p className="text-sm">{candidate.skills.length ? candidate.skills.join(", ") : "No skills stored."}</p>
        {candidate.qualifications.length ? (
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {candidate.qualifications.map((item) => (
              <li key={`${item.name}-${item.issuer ?? ""}`}>{item.name}{item.issuer ? ` · ${item.issuer}` : ""} · {item.source.replaceAll("_", " ")}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">No qualifications stored.</p>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Education</h2>
        {candidate.education?.length ? (
          <ul className="space-y-2 text-sm">
            {candidate.education.map((item) => (
              <li key={`${item.school}-${item.credential}`}>
                <p className="font-medium">{item.credential} · {item.school}</p>
                {item.details ? <p className="text-muted-foreground">{item.details}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No education stored.</p>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Employment history</h2>
        {candidate.experience.length === 0 ? (
          <p className="text-sm text-muted-foreground">No employment history stored.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {candidate.experience.map((entry) => (
              <li key={entry.id}>
                <p className="font-medium">{entry.title} · {entry.employer}</p>
                <p className="text-muted-foreground">{formatDate(entry.startDate)} – {entry.endDate ? formatDate(entry.endDate) : "Current"} · {VERIFICATION_LABEL[verificationStatus(entry)]}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Availability</h2>
        <p className="text-sm">{summariseAvailability(candidate.availability)}</p>
      </section>
      <section>
        <h2 className="mb-2 text-sm font-semibold">Applications</h2>
        {applications.length === 0 ? (
          <p className="text-sm text-muted-foreground">No applications stored.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {applications.map((application) => {
              const job = state.jobs.find((item) => item.id === application.jobId);
              return (
                <li key={application.id}>
                  {job ? <Link href={`/admin-portal/jobs/${job.id}`} className="text-primary hover:underline">{job.title}</Link> : "Job removed"}
                  <span className="ml-2 text-muted-foreground">{application.stage.replaceAll("_", " ")} · {formatDate(application.appliedAt)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
