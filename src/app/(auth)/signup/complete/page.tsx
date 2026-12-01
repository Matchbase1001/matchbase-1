import type { Metadata } from "next";
import { CompleteSignupScreen } from "@/components/auth/auth-screens";
import { applicationReturnPath } from "@/lib/jobs/public-link";

export const metadata: Metadata = { title: "Finish creating your profile" };

export default async function CompleteSignupPage({ searchParams }: PageProps<"/signup/complete">) {
  const next = applicationReturnPath((await searchParams).next);
  return <CompleteSignupScreen site="seeker" next={next ?? undefined} />;
}
