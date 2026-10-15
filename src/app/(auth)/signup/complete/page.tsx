import type { Metadata } from "next";
import { CompleteSignupScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Finish creating your profile" };

export default function CompleteSignupPage() {
  return <CompleteSignupScreen site="seeker" />;
}
