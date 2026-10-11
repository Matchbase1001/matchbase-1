import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <Logo />
      <div className="space-y-2">
        <p className="text-sm font-medium text-primary">404</p>
        <h1 className="text-2xl font-semibold">We couldn&apos;t find that page</h1>
        <p className="max-w-md text-sm text-muted-foreground">It may have moved, or you may not have access to it. If you followed a link from an email or invitation, it may have expired.</p>
      </div>
      <Link href="/" className="text-sm font-medium text-primary hover:underline">
        Go to the home page
      </Link>
    </main>
  );
}
