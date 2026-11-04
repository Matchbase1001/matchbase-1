import type { Metadata } from "next";
import { SignupScreen } from "@/components/auth/auth-screens";
import { parseProductIntent } from "@/lib/products/routing";

export const metadata: Metadata = { title: "Create your employer account" };

/** Employers only. Job seekers sign up on the main site (/signup). */
export default async function EmployerSignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const raw = typeof sp.product === "string" ? sp.product : undefined;
  const intent = parseProductIntent(raw);
  return <SignupScreen site="employer" productIntent={intent} />;
}
