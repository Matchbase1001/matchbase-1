import type { Metadata } from "next";
import { SignupScreen } from "@/components/auth/auth-screens";
import { applicationReturnPath } from "@/lib/jobs/public-link";

export const metadata: Metadata = { title: "Create your free profile" };

/** Job seekers only. Employers sign up on the employer site. The next param keeps the vacancy. */
export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const next = applicationReturnPath((await searchParams).next);
  return <SignupScreen site="seeker" next={next ?? undefined} />;
}
