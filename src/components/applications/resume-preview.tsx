import type { Candidate } from "@/lib/domain/types";
import { formatDate } from "@/lib/utils";

function monthYear(iso?: string) {
  return iso ? formatDate(iso.slice(0, 10), { month: "short", year: "numeric" }) : "";
}

/** A resume laid out from profile details, for demo records that have no stored file. */
export function ResumePreview({ candidate }: { candidate: Pick<Candidate, "fullName" | "headline" | "summary" | "location" | "experience" | "education" | "skills" | "qualifications"> }) {
  const education = candidate.education ?? [];
  return (
    <article className="space-y-4 text-sm" data-testid="resume-preview">
      <header>
        <h3 className="text-lg font-semibold">{candidate.fullName}</h3>
        <p className="text-muted-foreground">
          {[candidate.headline, candidate.location.label].filter(Boolean).join(" · ")}
        </p>
      </header>
      {candidate.summary ? <p className="whitespace-pre-line">{candidate.summary}</p> : null}
      {candidate.experience.length ? (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Experience</h4>
          <ul className="space-y-2.5">
            {candidate.experience.map((e) => (
              <li key={e.id}>
                <p className="font-medium">
                  {e.title} · {e.employer}
                </p>
                <p className="text-xs text-muted-foreground">
                  {monthYear(e.startDate)} – {e.endDate ? monthYear(e.endDate) : "Present"}
                </p>
                {e.responsibilities ? <p className="mt-0.5 text-[13px] whitespace-pre-line">{e.responsibilities}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {education.length ? (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Education</h4>
          <ul className="space-y-1.5">
            {education.map((e) => (
              <li key={e.id}>
                <p className="font-medium">
                  {e.credential} · {e.school}
                </p>
                {e.startDate || e.endDate ? (
                  <p className="text-xs text-muted-foreground">
                    {monthYear(e.startDate)}
                    {e.startDate ? " – " : ""}
                    {e.endDate ? monthYear(e.endDate) : "Present"}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {candidate.qualifications.length ? (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Licences and certificates</h4>
          <ul className="list-disc space-y-0.5 pl-4">
            {candidate.qualifications.map((q, i) => (
              <li key={i}>{q.name}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {candidate.skills.length ? (
        <section>
          <h4 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Skills</h4>
          <p>{candidate.skills.join(" · ")}</p>
        </section>
      ) : null}
    </article>
  );
}
