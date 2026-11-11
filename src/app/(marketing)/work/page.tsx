import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Find work",
  description: "Create a personal Matchbase profile to look for work. This is separate from an employer account.",
};

/** Worker-facing public page. It is not the employer product homepage. */
export default function FindWorkPage() {
  return (
    <section className="border-b border-border">
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:py-24">
        <p className="text-sm font-semibold text-primary">For people looking for work</p>
        <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-navy sm:text-5xl">Find work that fits your hours.</h1>
        <p className="mt-6 text-lg leading-relaxed text-muted-foreground">
          A personal profile is for applications, interviews and your own availability. It is separate from an employer workspace used to hire or manage a team.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/signup">
              Create a free profile <ArrowRight aria-hidden />
            </Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/login">Sign in</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
