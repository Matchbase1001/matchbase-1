"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Sign-in from a public job page returns the person to that same vacancy. */
export function PublicSignInLink() {
  const path = usePathname();
  const href = path.startsWith("/apply/") ? `/login?next=${encodeURIComponent(path)}` : "/login";
  return (
    <Link href={href} className="text-sm text-muted-foreground hover:text-foreground">
      Sign in
    </Link>
  );
}
