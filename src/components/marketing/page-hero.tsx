import Link from "next/link";
import { Button } from "@/components/ui/button";

export function PageHero({
  eyebrow,
  title,
  description,
  primary = { href: "/employers/signup", label: "Get Started" },
  secondary = { href: "/employers/login?demo=1", label: "Explore the demo" },
}: {
  eyebrow: string;
  title: string;
  description: string;
  primary?: { href: string; label: string } | null;
  secondary?: { href: string; label: string } | null;
}) {
  return (
    <section className="border-b border-border bg-surface">
      <div className="mx-auto max-w-4xl px-4 py-16 text-center sm:px-6 sm:py-20">
        <p className="text-sm font-semibold text-primary">{eyebrow}</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-navy sm:text-5xl">{title}</h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-muted-foreground">{description}</p>
        {primary || secondary ? (
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            {primary ? (
              <Button asChild size="lg">
                <Link href={primary.href}>{primary.label}</Link>
              </Button>
            ) : null}
            {secondary ? (
              <Button asChild size="lg" variant="secondary">
                <Link href={secondary.href}>{secondary.label}</Link>
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
