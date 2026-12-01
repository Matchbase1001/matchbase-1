import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { VERIFICATION_LABEL, VERIFICATION_TONE, verificationStatus } from "@/lib/profile/passport";
import { requireCandidate } from "@/server/auth/session";

export const metadata: Metadata = { title: "Verify employment" };

export default async function EmploymentVerificationPage() {
  const { candidate } = await requireCandidate();
  return (
    <section className="mx-auto max-w-xl">
      <Link href="/candidate/verify" className="text-sm text-primary hover:underline">
        Verification overview
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight">Verify employment</h1>
      <p className="mt-2 text-sm text-muted-foreground">Choose one role. A previous employer confirms that role only, without a Matchbase account.</p>
      {candidate.experience.length ? (
        <ul className="mt-6 space-y-3">
          {candidate.experience.map((role) => {
            const status = verificationStatus(role);
            return (
              <li key={role.id}>
                <Link href={`/candidate/verify/employment/${role.id}`} className="block rounded-xl border border-border bg-surface p-4 hover:border-border-strong">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{role.title}</span>
                    <Badge tone={VERIFICATION_TONE[status]}>{VERIFICATION_LABEL[status]}</Badge>
                  </span>
                  <span className="mt-1 block text-sm text-muted-foreground">
                    {role.employer}
                    {role.startDate ? ` · ${role.startDate.slice(0, 7)}` : ""}
                    {role.endDate ? ` – ${role.endDate.slice(0, 7)}` : " – present"}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Add a role on your <Link href="/candidate/profile" className="text-primary hover:underline">profile</Link> before you can request confirmation.
        </p>
      )}
    </section>
  );
}
