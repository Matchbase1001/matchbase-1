import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { OAuthSignupForm } from "@/components/auth/oauth-signup-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PROVIDER_LABELS } from "@/server/auth/oidc";
import { readPendingSignup } from "@/server/auth/oauth-signup";
import { getSessionUser, homeFor } from "@/server/auth/session";

export const metadata: Metadata = { title: "Finish creating your account" };

export default async function CompleteSignupPage({ searchParams }: PageProps<"/signup/complete">) {
  const sp = await searchParams;
  const pending = await readPendingSignup();
  if (!pending) {
    const session = await getSessionUser();
    redirect(session ? homeFor(session.user) : "/signup");
  }
  const provider = PROVIDER_LABELS[pending.provider];
  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle className="text-xl">Finish creating your account</CardTitle>
        <CardDescription>
          {pending.email ? (
            <>
              You&apos;re signed in with {provider} as <span className="font-medium text-foreground">{pending.email}</span>.{" "}
            </>
          ) : (
            <>You&apos;re signed in with {provider}. </>
          )}
          We&apos;ve filled in what {provider} shared and only ask for what&apos;s missing. There&apos;s no password to set.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <OAuthSignupForm
          initialType={sp.role === "candidate" ? "candidate" : "employer"}
          initialName={pending.name ?? ""}
          providerLabel={provider}
          verifiedEmail={pending.email}
          suggestedEmail={pending.suggestedEmail}
        />
        <p className="text-center text-sm text-muted-foreground">
          Not you?{" "}
          <Link href="/login" className="font-medium text-primary hover:underline">
            Use a different account
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
