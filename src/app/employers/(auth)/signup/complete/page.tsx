import type { Metadata } from "next";
import { CompleteSignupScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Finish creating your employer account" };

export default function EmployerCompleteSignupPage() {
  return <CompleteSignupScreen site="employer" />;
}
