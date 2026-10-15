import type { Metadata } from "next";
import Link from "next/link";
import { SignupForm } from "@/components/auth/signup-form";
import { OAuthButtons, OrDivider } from "@/components/auth/oauth-buttons";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { signInOptions } from "@/server/auth/oidc";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignupPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const role = sp.role === "candidate" ? "candidate" : "employer";
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">Create your account</CardTitle>
        <CardDescription>Employers start on the free plan — no credit card needed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <OAuthButtons options={signInOptions()} next={`/signup/complete?role=${role}`} verb="Sign up" />
        <OrDivider label="or sign up with email" />
        <SignupForm initialType={role} />
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
