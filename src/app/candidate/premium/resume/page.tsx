import type { Metadata } from "next";
import Link from "next/link";
import { CreateResumeButton } from "@/components/premium/premium-actions";
import { PremiumGate } from "@/components/premium/premium-gate";
import { RESUME_TEMPLATES } from "@/lib/premium/resume-draft";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { listResumes } from "@/server/premium/store";

export const metadata: Metadata = { title: "Resume builder" };

export default async function PremiumResumePage() {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) {
    return <PremiumGate title="AI Resume Builder" body="Create resumes from your Matchbase profile, keep versions, and download a PDF. Free job search and your uploaded resume stay as they are." />;
  }
  const resumes = await listResumes(candidate.id);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Resume builder</h1>
      <p className="max-w-2xl text-sm text-muted-foreground">A new resume copies the employment, skills, and qualifications already on your profile. Editing it marks it as yours, and a later profile update will not overwrite it.</p>
      <CreateResumeButton />
      <ul className="grid gap-3 sm:grid-cols-2">
        {RESUME_TEMPLATES.map((template) => (
          <li key={template.id} className="rounded-lg border border-border p-3 text-sm">
            <p className="font-medium">{template.name}</p>
            <p className="text-muted-foreground">{template.note}</p>
          </li>
        ))}
      </ul>
      <ul className="space-y-2">
        {resumes.map((resume) => (
          <li key={resume.id}>
            <Link href={`/candidate/premium/resume/${resume.id}`} className="block rounded-lg border border-border p-3 hover:border-primary/40">
              <p className="font-medium">{resume.name}</p>
              <p className="text-xs text-muted-foreground">{resume.kind} · {resume.templateId} · updated {new Date(resume.updatedAt).toLocaleString("en-AU")}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
