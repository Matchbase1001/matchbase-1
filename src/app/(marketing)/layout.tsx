import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";

/** Platform marketing: Hiring, Teams, pricing and job-seeker entry. */
export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader site="platform" />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter site="platform" />
    </div>
  );
}
