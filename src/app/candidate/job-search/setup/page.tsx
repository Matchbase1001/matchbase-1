import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { getSessionUser } from "@/server/auth/session";
import { redirect } from "next/navigation";
import { TEAMS_MY_WORK_HOME } from "@/lib/products/routing";

export const metadata: Metadata = { title: "Set up Job Search" };

/** Shown when an employment account has no personal candidate profile. Does not open My work. */
export default async function JobSearchSetupPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.user.candidateId) redirect("/candidate/dashboard");
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        eyebrow="Find work"
        title="Job Search needs a personal profile"
        description="Your employment record is not a job-search profile. Applications, a CV and discoverability stay on a separate personal profile."
      />
      <p className="text-sm leading-relaxed text-muted-foreground">
        This account does not have that profile yet. Creating one is not attached automatically to an existing employment. You can stay in My work, or create a personal profile from the public sign-up page after signing out.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild>
          <Link href={TEAMS_MY_WORK_HOME}>Back to My work</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/signup">Create a free profile</Link>
        </Button>
      </div>
    </div>
  );
}
