import type { Metadata } from "next";
import { SignupScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Create your free profile" };

/** Job seekers only. Employers sign up on the employer site (/employers/signup). */
export default function SignupPage() {
  return <SignupScreen site="seeker" />;
}
