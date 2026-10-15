import { SiteFooter, SiteHeader } from "@/components/marketing/site-chrome";

/** The main site, for job seekers. Employers have their own site under /employers. */
export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader site="seeker" />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter site="seeker" />
    </div>
  );
}
