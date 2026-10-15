import type { Metadata } from "next";
import { LoginScreen } from "@/components/auth/auth-screens";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  return <LoginScreen site="seeker" searchParams={await searchParams} />;
}
