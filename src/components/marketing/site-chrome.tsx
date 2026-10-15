import Link from "next/link";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme";
import { MobileNav, type NavLink } from "./mobile-nav";

/** The job-seeker site lives at "/", the employer site at "/employers". Each has its own sign-in and signup. */
export type Site = "seeker" | "employer";

export const SITES = {
  seeker: {
    home: "/",
    login: "/login",
    signup: "/signup",
    nav: [
      { href: "/#how-it-works", label: "How it works" },
      { href: "/#why", label: "Why Matchbase" },
      { href: "/#privacy", label: "Your privacy" },
      { href: "/#faq", label: "Questions" },
    ],
    /** Top-right button: each site links to the other one. */
    cta: { href: "/employers", label: "Employer Site" },
  },
  employer: {
    home: "/employers",
    login: "/employers/login",
    signup: "/employers/signup",
    nav: [
      { href: "/employers/features", label: "Features" },
      { href: "/employers/solutions", label: "Solutions" },
      { href: "/employers/pricing", label: "Pricing" },
    ],
    cta: { href: "/", label: "Employee Site" },
  },
} satisfies Record<Site, { home: string; login: string; signup: string; nav: NavLink[]; cta: NavLink }>;

export function SiteLogo({ site }: { site: Site }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Logo href={SITES[site].home} />
      <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">{site === "employer" ? "Employers" : "Employees"}</span>
    </span>
  );
}

export function SiteHeader({ site }: { site: Site }) {
  const s = SITES[site];
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-6 px-4 sm:px-6">
        <div className="flex items-center gap-8">
          <SiteLogo site={site} />
          <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {s.nav.map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
                {n.label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle className="hidden sm:inline-flex" />
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link href={s.login}>Log in</Link>
          </Button>
          <Button asChild className="hidden sm:inline-flex">
            <Link href={s.cta.href}>{s.cta.label}</Link>
          </Button>
          <MobileNav links={[...s.nav, { href: s.login, label: "Log in" }]} cta={s.cta} />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ site }: { site: Site }) {
  const cols: { title: string; links: [string, string][] }[] =
    site === "employer"
      ? [
          {
            title: "Product",
            links: [
              ["Features", "/employers/features"],
              ["Solutions", "/employers/solutions"],
              ["Pricing", "/employers/pricing"],
              ["Interactive demo", "/employers/login?demo=1"],
            ],
          },
          {
            title: "Employers",
            links: [
              ["Create an employer account", "/employers/signup"],
              ["Employer log in", "/employers/login"],
              ["Looking for work?", "/"],
            ],
          },
        ]
      : [
          {
            title: "Job seekers",
            links: [
              ["How it works", "/#how-it-works"],
              ["Create a free profile", "/signup"],
              ["Log in", "/login"],
              ["Try the demo", "/login?demo=1"],
            ],
          },
          {
            title: "Hiring?",
            links: [["Employer site", "/employers"]],
          },
        ];
  cols.push({
    title: "Legal",
    links: [
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
    ],
  });
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
        <div>
          <SiteLogo site={site} />
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            {site === "employer" ? brand.description : "Find work that fits your hours, pay and location, and see exactly why each job suits you."}
          </p>
          <p className="mt-4 text-xs text-muted-foreground">
            {site === "employer"
              ? "Recommendations support people — they never make hiring decisions on their own."
              : "Free for job seekers, always. Your applications stay private to the employer you send them to."}
          </p>
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <p className="text-sm font-semibold">{c.title}</p>
            <ul className="mt-3 space-y-2">
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="text-sm text-muted-foreground hover:text-foreground">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 text-xs text-muted-foreground sm:flex-row sm:justify-between sm:px-6">
          <span>
            © {new Date().getFullYear()} {brand.legalName}. All demo data is fictional.
          </span>
          <span>{brand.supportEmail}</span>
        </div>
      </div>
    </footer>
  );
}
