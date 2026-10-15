import type { Metadata } from "next";
import { SignupScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Create your employer account" };

/** Employers only. Job seekers sign up on the main site (/signup). */
export default function EmployerSignupPage() {
  return <SignupScreen site="employer" />;
}
