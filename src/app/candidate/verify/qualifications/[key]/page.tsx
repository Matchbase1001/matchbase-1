import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { QualificationJourney } from "@/components/verification/qualification-journey";
import { qualificationMatches } from "@/lib/profile/qualification-methods";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify a qualification" };

export default async function QualificationPage({ params }: PageProps<"/candidate/verify/qualifications/[key]">) {
  const { key } = await params;
  const { candidate } = await requireCandidate();
  const item = candidate.qualifications.find((entry) => qualificationMatches(entry, key));
  if (!item) notFound();
  return (
    <>
      <Link href="/candidate/verify/qualifications" className="sr-only">
        All qualifications
      </Link>
      <QualificationJourney item={item} others={candidate.qualifications} />
    </>
  );
}
