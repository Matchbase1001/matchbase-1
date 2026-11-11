import Link from "next/link";
import { brand } from "@/config/brand";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme";
import { cn } from "@/lib/utils";
import { MobileNav, type NavLink } from "./mobile-nav";

function AudienceLink({ href, current, children }: { href: string; current: boolean; children: string }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(
        "inline-flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-semibold sm:h-9 sm:px-3 sm:text-sm",
        current ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-neutral-bg hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

/**
 * Platform marketing chrome. Employer-specific deep pages remain under /employers;
 * product destinations are /hiring, /teams and /pricing on the primary domain.
 * `seeker` remains valid for auth screens (same destinations as `platform`).
 */
export type Site = "platform" | "seeker" | "employer";

const PLATFORM_SITE = {
  home: "/",
  login: "/login",
  signup: "/signup",
  nav: [
    { href: "/hiring", label: "Hiring" },
    { href: "/teams", label: "Teams" },
    { href: "/pricing", label: "Pricing" },
  ],
  cta: { href: "/signup", label: "Looking for work" },
} as const satisfies { home: string; login: string; signup: string; nav: NavLink[]; cta: NavLink };

export const SITES = {
  platform: PLATFORM_SITE,
  seeker: PLATFORM_SITE,
  employer: {
    home: "/employers",
    login: "/employers/login",
    signup: "/employers/signup",
    nav: [
      { href: "/hiring", label: "Hiring" },
      { href: "/teams", label: "Teams" },
      { href: "/pricing", label: "Pricing" },
      { href: "/employers/features", label: "Features" },
    ],
    cta: { href: "/", label: "For job seekers" },
  },
} satisfies Record<Site, { home: string; login: string; signup: string; nav: NavLink[]; cta: NavLink }>;

function resolveSite(site: Site): "platform" | "employer" {
  return site === "employer" ? "employer" : "platform";
}

export function SiteLogo({ site }: { site: Site }) {
  const resolved = resolveSite(site);
  return (
    <span className="inline-flex items-center gap-2">
      <Logo href={SITES[resolved].home} />
      {resolved === "employer" ? (
        <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">Employers</span>
      ) : null}
    </span>
  );
}

export function SiteHeader({ site }: { site: Site }) {
  const resolved = resolveSite(site);
  const s = SITES[resolved];
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:gap-6 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3 lg:gap-8">
          <Logo href={s.home} />
          <div className="flex shrink-0 items-center gap-1">
            <AudienceLink href="/employers" current={resolved === "employer"}>
              Employers
            </AudienceLink>
            <AudienceLink href="/" current={resolved === "platform"}>
              Employees
            </AudienceLink>
          </div>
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
            <Link href={s.login}>Sign in</Link>
          </Button>
          <Button asChild className="hidden sm:inline-flex">
            <Link href={s.cta.href}>{s.cta.label}</Link>
          </Button>
          <MobileNav links={[...s.nav, { href: s.login, label: "Sign in" }]} cta={s.cta} />
        </div>
      </div>
    </header>
  );
}

export function SiteFooter({ site }: { site: Site }) {
  const resolved = resolveSite(site);
  const cols: { title: string; links: [string, string][] }[] =
    resolved === "employer"
      ? [
          {
            title: "Products",
            links: [
              ["Hiring", "/hiring"],
              ["Teams", "/teams"],
              ["Pricing", "/pricing"],
              ["Features", "/employers/features"],
            ],
          },
          {
            title: "Employers",
            links: [
              ["Create an employer account", "/employers/signup"],
              ["Employer sign in", "/employers/login"],
              ["Looking for work?", "/"],
            ],
          },
        ]
      : [
          {
            title: "Products",
            links: [
              ["Hiring", "/hiring"],
              ["Teams", "/teams"],
              ["Pricing", "/pricing"],
            ],
          },
          {
            title: "Job seekers",
            links: [
              ["Create a free profile", "/signup"],
              ["Sign in", "/login"],
              ["Try the demo", "/login?demo=1"],
            ],
          },
          {
            title: "Employers",
            links: [
              ["Employer overview", "/employers"],
              ["Employer sign in", "/employers/login"],
            ],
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
          <SiteLogo site={resolved} />
          <p className="mt-3 max-w-xs text-sm text-muted-foreground">
            {resolved === "employer"
              ? brand.description
              : "Matchbase Hiring and Matchbase Teams share one login and organisation — use the products you need."}
          </p>
          <p className="mt-4 text-xs text-muted-foreground">
            {resolved === "employer"
              ? "Recommendations support people — they never make hiring decisions on their own."
              : "Finding jobs and applying are free. Choose whether to opt in to employer discovery."}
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
