import type { Metadata } from "next";
import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";

export const metadata: Metadata = { title: { default: "Matchbase for employers", template: "%s · Matchbase for employers" } };

/** The employer site: everything here is about hiring. Job seekers have the main site at "/". */
export default function EmployerSiteLayout({ children }: LayoutProps<"/employers">) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader site="employer" />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter site="employer" />
    </div>
  );
}
