import type { Candidate } from "@/lib/domain/types";
import type { ResumeSection, ResumeTemplateId } from "@/lib/premium/types";

export const RESUME_TEMPLATES: { id: ResumeTemplateId; name: string; note: string }[] = [
  { id: "modern", name: "Modern Professional", note: "Clear headings and short blocks." },
  { id: "corporate", name: "Corporate", note: "Traditional order: summary, experience, education." },
  { id: "minimal", name: "Minimal", note: "Few headings and compact lines." },
  { id: "creative", name: "Creative", note: "Summary first, then skills, then roles." },
  { id: "executive", name: "Executive", note: "Achievements called out under each role." },
  { id: "entry", name: "Entry Level", note: "Education and skills before a short work history." },
];

function section(heading: string, body: string): ResumeSection {
  return { id: heading.toLowerCase().replace(/[^a-z0-9]+/g, "-"), heading, body: body.trim() };
}

/** Copies text the candidate already saved. It does not rewrite it. */
export function resumeDraftFromProfile(candidate: Candidate): { summary: string; sections: ResumeSection[] } {
  const roles = candidate.experience.map((role) => {
    const dates = `${role.startDate.slice(0, 7)} – ${role.endDate ? role.endDate.slice(0, 7) : "Present"}`;
    const achievements = role.achievements ? `\n${role.achievements}` : "";
    return `${role.title} · ${role.employer} · ${dates}\n${role.responsibilities}${achievements}`;
  });
  const education = (candidate.education ?? []).map((item) => `${item.credential} · ${item.school}${item.details ? `\n${item.details}` : ""}`);
  const qualifications = candidate.qualifications.map((item) => item.name);
  return {
    summary: candidate.summary || candidate.headline,
    sections: [
      section("Experience", roles.join("\n\n") || "No employment history is saved on your profile yet."),
      section("Skills", candidate.skills.join(", ") || "No skills are saved on your profile yet."),
      section("Qualifications", qualifications.join("\n") || "No qualifications are saved on your profile yet."),
      section("Education", education.join("\n\n") || "No education is saved on your profile yet."),
    ].filter((item) => item.body.length > 0),
  };
}

/** Experience rows whose title shares a word with the job title or a requirement label. */
export function relevantExperience(candidate: Candidate, jobText: string): string[] {
  const wanted = new Set(
    jobText
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .filter((word) => word.length > 3),
  );
  return candidate.experience
    .filter((role) => `${role.title} ${role.responsibilities}`.toLowerCase().split(/[^a-z0-9+]+/).some((word) => wanted.has(word)))
    .map((role) => role.title);
}
