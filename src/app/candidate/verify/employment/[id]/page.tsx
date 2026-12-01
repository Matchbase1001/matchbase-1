import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmploymentJourney } from "@/components/verification/employment-journey";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify employment" };

export default async function EmploymentRolePage({ params }: PageProps<"/candidate/verify/employment/[id]">) {
  const { id } = await params;
  const { candidate } = await requireCandidate();
  const entry = candidate.experience.find((role) => role.id === id);
  if (!entry) notFound();
  return <EmploymentJourney entry={entry} candidateName={candidate.fullName} />;
}
