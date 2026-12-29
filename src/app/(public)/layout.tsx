import Link from "next/link";
import { brand } from "@/config/brand";
import { PublicSignInLink } from "@/components/apply/public-sign-in";
import { getSessionUser } from "@/server/auth/session";
import { Logo } from "@/components/brand/logo";
import { WelcomeGate } from "@/components/auth/welcome-gate";

/** Minimal chrome for account-less pages (hosted application forms, applicant status links). */
export default async function PublicLayout({ children }: LayoutProps<"/">) {
  const session = await getSessionUser().catch(() => null);
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          <Logo />
          {session ? (
            <Link href={session.user.candidateId ? "/candidate/applications" : "/employer/dashboard"} className="text-sm text-muted-foreground hover:text-foreground">
              {session.user.candidateId ? "My applications" : "Dashboard"}
            </Link>
          ) : (
            <PublicSignInLink />
          )}
        </div>
      </header>
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        Powered by {brand.name} ·{" "}
        <Link href="/privacy" className="hover:text-foreground">
          Privacy
        </Link>{" "}
        · Applying is always free.
      </footer>
      <WelcomeGate />
    </div>
  );
}
