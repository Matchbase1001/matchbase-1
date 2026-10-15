import type { Metadata } from "next";
import { LoginScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Employer sign in" };

export default async function EmployerLoginPage({ searchParams }: PageProps<"/employers/login">) {
  return <LoginScreen site="employer" searchParams={await searchParams} />;
}
