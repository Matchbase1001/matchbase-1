import Link from "next/link";
import { ArrowRight, Route } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const STEPS = [
  { label: "Open the Retail Team Member vacancy", href: "/employer/jobs/job_flagship" },
  { label: "Change a requirement and watch matching recalculate", href: "/employer/jobs/job_flagship?tab=requirements" },
  { label: "Open Sam Rivera and request a clarification", href: "/employer/candidates/app_sam_flagship" },
  { label: "Switch to Sam (user menu) and answer it", href: "/candidate/messages" },
  { label: "Return and see the updated compatibility", href: "/employer/candidates/app_sam_flagship" },
  { label: "Try the What-if Simulator", href: "/employer/simulator?job=job_flagship" },
  { label: "Solve the Workforce Puzzle", href: "/employer/workforce?plan=plan_flagship" },
];

export function DemoGuide() {
  return (
    <Card className="border-dashed border-primary/40 bg-primary-soft/30">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Route className="size-4 text-primary" aria-hidden /> Guided demo
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.label}>
              <Link href={s.href} className="group flex items-start gap-2 rounded-md p-1.5 text-[13px] hover:bg-surface">
                <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">{i + 1}</span>
                <span className="flex-1">{s.label}</span>
                <ArrowRight className="mt-0.5 size-3.5 text-primary opacity-0 group-hover:opacity-100" aria-hidden />
              </Link>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
