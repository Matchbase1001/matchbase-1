"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Dialog as RDialog } from "radix-ui";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPremiumMoney, PREMIUM_PRICES, premiumAnnualSavingCents } from "@/lib/premium/pricing";
import { cn } from "@/lib/utils";

const SLIDES = [
  {
    id: "discover",
    eyebrow: "Skip jobs that were never going to work",
    title: "Discover jobs",
    body: "Free search shows you everything. Premium lets you decide what is worth your time. Set pay, industry, arrangement, and how new the ad is, then save that search so you are not rebuilding it after every shift.",
    points: [
      "Each recommendation says why it appeared.",
      "Dismiss a job once and it stays dismissed.",
      "Compare the pay the employer published with what you asked for.",
    ],
    visual: DiscoverVisual,
  },
  {
    id: "match",
    eyebrow: "Apply where you can actually compete",
    title: "See your match",
    body: "A role can look perfect and still fail an essential you never saw. Premium scores it against your skills, experience, qualifications, location, pay, and preferences before you spend an evening writing.",
    points: [
      "The percentage comes from the job and your profile.",
      "Each part has a short reason, so the gap is obvious.",
      "A written note cannot change the number.",
    ],
    visual: MatchVisual,
  },
  {
    id: "resume",
    eyebrow: "A resume for one job, without losing yours",
    title: "Resume builder",
    body: "Your profile is already here. Premium turns it into a resume you edit, keep as versions, and copy for a single role. The Pitt Street version never overwrites the one you send everywhere else.",
    points: [
      "Start from the profile you already keep.",
      "Download a PDF when you are ready to send it.",
      "Write a cover letter beside that copy, for that job.",
    ],
    visual: ResumeVisual,
  },
  {
    id: "interview",
    eyebrow: "Say the hard answer before someone asks it",
    title: "Interview practice",
    body: "The questions come from that job’s requirements, not a generic list. You write the answer. The feedback is about what you wrote, so you walk in having already handled the part that usually catches people.",
    points: [
      "Practice the requirements they actually listed.",
      "Feedback does not judge your personality.",
      "It does not promise you the role. You just show up ready.",
    ],
    visual: InterviewVisual,
  },
  {
    id: "career",
    eyebrow: "See the title after this one",
    title: "Career path",
    body: "Premium only shows a next title when your saved roles match a documented path. A retail history can point to store manager or area manager, and each step says why that move is the usual one.",
    points: [
      "Paths come from your own titles, not a quiz.",
      "Every step includes the reason it is a normal move.",
      "No course and no training provider is sold to you.",
    ],
    visual: CareerVisual,
  },
  {
    id: "alerts",
    eyebrow: "Hear about it while the ad is still open",
    title: "Job alerts",
    body: "The roles you want get filled while you are on shift. You choose the industry, title, location, pay, and how often to be told. Pause them the week you are not looking.",
    points: [
      "Alerts watch published jobs, not shifts or rosters.",
      "A job you already dismissed is not sent again.",
      "You set the rules. Nothing is guessed for you.",
    ],
    visual: AlertsVisual,
  },
] as const;

export function PremiumIntroDialog({
  open,
  onOpenChange,
  joined,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  joined: boolean;
}) {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index] ?? SLIDES[0];
  const Visual = slide.visual;

  return (
    <RDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setIndex(0);
        onOpenChange(next);
      }}
    >
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-navy/50 backdrop-blur-[2px] dark:bg-black/70" />
        <RDialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[min(92vh,820px)] w-[calc(100vw-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card shadow-2xl focus-visible:outline-none">
          <RDialog.Close asChild>
            <Button variant="ghost" size="icon-sm" className="absolute top-3 right-3 z-10" aria-label="Close">
              <X />
            </Button>
          </RDialog.Close>

          <div key={slide.id} className="grid min-h-0 flex-1 overflow-y-auto md:h-[396px] md:grid-cols-2 md:overflow-hidden">
            <div className="bg-background px-6 py-7 md:px-8 md:py-9">
              <p className="text-sm font-semibold text-primary">{slide.eyebrow}</p>
              <div className="mt-4">
                <Visual />
              </div>
            </div>
            <div className="px-6 py-7 pr-12 md:px-8 md:py-9">
              <RDialog.Title className="text-2xl font-semibold tracking-tight">{slide.title}</RDialog.Title>
              <RDialog.Description className="mt-3 text-sm leading-relaxed text-muted-foreground">{slide.body}</RDialog.Description>
              <ul className="mt-5 space-y-3">
                {slide.points.map((point) => (
                  <li key={point} className="flex gap-2.5 text-sm leading-snug">
                    <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <Check className="size-3" aria-hidden />
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="border-t border-border px-6 py-4">
            <div className="flex items-center justify-center gap-2">
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Previous feature" disabled={index === 0} onClick={() => setIndex((current) => Math.max(0, current - 1))}>
                <ChevronLeft />
              </Button>
              <div className="flex items-center" aria-label="Feature slides">
                {SLIDES.map((item, itemIndex) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.title}
                    aria-current={itemIndex === index ? "step" : undefined}
                    className="flex size-6 items-center justify-center"
                    onClick={() => setIndex(itemIndex)}
                  >
                    <span className={cn("size-1.5 rounded-full", itemIndex === index ? "bg-primary" : "bg-border-strong")} />
                  </button>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next feature"
                disabled={index === SLIDES.length - 1}
                onClick={() => setIndex((current) => Math.min(SLIDES.length - 1, current + 1))}
              >
                <ChevronRight />
              </Button>
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">
              {PREMIUM_PRICES.month.label} a month, or {PREMIUM_PRICES.year.label} a year. Annual saves {formatPremiumMoney(premiumAnnualSavingCents())}. Cancel in billing and you keep Premium until the period ends.
            </p>
            <div className="mt-3 flex justify-center">
              <Button asChild size="lg">
                <Link href={joined ? "/candidate/premium/billing" : "/candidate/premium/checkout"}>{joined ? "Manage Premium" : "Join Premium"}</Link>
              </Button>
            </div>
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

function Stage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-56 items-center justify-center rounded-3xl border border-card-border bg-surface shadow-card px-5 py-6 md:min-h-72" aria-hidden>
      {children}
    </div>
  );
}

function DiscoverVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px]">
        <div className="flex h-9 items-center rounded-lg border border-border bg-background px-3 text-xs text-muted-foreground">Search jobs</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="premium-chip rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">Sydney</span>
          <span className="premium-chip premium-d2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">$30/hr+</span>
          <span className="premium-chip premium-d3 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary">Retail</span>
        </div>
        <div className="premium-result mt-3 rounded-xl border border-border bg-background px-3 py-2.5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Retail team member</p>
              <p className="text-[11px] text-muted-foreground">Pitt Street · Full time</p>
            </div>
            <span className="text-sm font-semibold text-intelligence-text tabular-nums">92</span>
          </div>
          <p className="premium-why mt-2 border-t border-border pt-2 text-[11px] text-primary">Shown because Sydney and pay match</p>
        </div>
      </div>
    </Stage>
  );
}

function MatchVisual() {
  return (
    <Stage>
      <div className="flex w-full max-w-[280px] items-center gap-4">
        <div className="relative size-20 shrink-0">
          <svg viewBox="0 0 52 52" className="size-20 -rotate-90">
            <circle cx="26" cy="26" r="20" fill="none" stroke="var(--border)" strokeWidth="4" />
            <circle className="premium-score-arc" cx="26" cy="26" r="20" fill="none" stroke="var(--intelligence)" strokeWidth="4" strokeLinecap="round" />
          </svg>
          <span className="premium-score-num absolute inset-0 flex items-center justify-center text-lg font-semibold tabular-nums">82</span>
        </div>
        <div className="min-w-0 flex-1 space-y-2.5">
          <Meter label="Skills" detail="Retail, service" className="premium-fill-a" width="w-full" />
          <Meter label="Experience" detail="2 years" className="premium-fill-b" width="w-4/5" />
          <Meter label="Pay" detail="Meets yours" className="premium-fill-c" width="w-3/5" />
        </div>
      </div>
    </Stage>
  );
}

function Meter({ label, detail, className, width }: { label: string; detail: string; className: string; width: string }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[11px]">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">{detail}</span>
      </div>
      <div className={`h-1.5 overflow-hidden rounded-full bg-border ${width}`}>
        <div className={`premium-fill h-full origin-left bg-intelligence ${className}`} />
      </div>
    </div>
  );
}

function ResumeVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px] rounded-xl border border-border bg-background px-4 py-3.5 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Jordan Lee</p>
            <div className="premium-edit relative mt-1 -mx-1 h-5 rounded px-1">
              <span className="premium-role-a absolute inset-0 flex items-center text-xs font-medium whitespace-nowrap text-muted-foreground">Retail assistant</span>
              <span className="premium-role-b absolute inset-0 flex items-center text-xs font-medium whitespace-nowrap text-primary">
                Retail team member
                <span className="premium-caret ml-0.5 h-3 w-px bg-primary" />
              </span>
            </div>
          </div>
          <span className="premium-version shrink-0 rounded-md bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold text-primary">Version 2</span>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Sydney · Retail</p>
        <p className="mt-3 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Experience</p>
        <p className="mt-1 text-xs font-medium">Northwind · 2023 – now</p>
        <p className="premium-bullet mt-1 flex items-center text-[11px] text-foreground">
          <span className="whitespace-nowrap">Opened the Saturday floor</span>
        </p>
      </div>
    </Stage>
  );
}

function InterviewVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px]">
        <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Practice</p>
        <p className="mt-2 rounded-xl border border-border bg-background px-3 py-2 text-sm">Tell us about a busy Saturday.</p>
        <div className="mt-2 rounded-xl bg-primary-soft px-3 py-2">
          <p className="premium-answer text-sm text-primary">I ran the floor through the Saturday rush.</p>
        </div>
        <p className="premium-feedback mt-2 rounded-lg border border-primary/30 bg-background px-2.5 py-1.5 text-[11px]">
          <span className="font-medium text-primary">Feedback</span>
          <span className="text-muted-foreground"> · Name the rush, not just the shift</span>
        </p>
      </div>
    </Stage>
  );
}

function CareerVisual() {
  return (
    <Stage>
      <ol className="w-full max-w-[260px] list-none text-sm">
        <li className="flex gap-3">
          <span className="mt-1 size-2 shrink-0 rounded-full bg-foreground" />
          <span>
            <span className="font-medium">Sales assistant</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">Where you are now</span>
          </span>
        </li>
        <li className="premium-path ml-[3px] h-5 w-px origin-top bg-primary" aria-hidden />
        <li className="premium-step-2 flex gap-3">
          <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />
          <span>
            <span className="font-medium text-primary">Team leader</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">Running a shift is the usual step</span>
          </span>
        </li>
        <li className="premium-path-late ml-[3px] h-5 w-px origin-top bg-primary" aria-hidden />
        <li className="premium-step-3 flex gap-3">
          <span className="mt-1 size-2 shrink-0 rounded-full bg-primary" />
          <span>
            <span className="font-medium text-primary">Store manager</span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">One shop, then several</span>
          </span>
        </li>
      </ol>
    </Stage>
  );
}

function AlertsVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px]">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
          <span className="premium-bell">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 7H3s3 0 3-7" />
              <path d="M10 19a2 2 0 0 0 4 0" />
            </svg>
          </span>
          2 new roles
        </div>
        <div className="premium-alert rounded-xl border border-border bg-background px-3 py-2.5 shadow-xs">
          <p className="text-sm font-medium">Retail team member</p>
          <p className="text-[11px] text-muted-foreground">Pitt Street · A$32/hr · today</p>
        </div>
        <div className="premium-alert-late mt-2 rounded-xl border border-border bg-background px-3 py-2.5">
          <p className="text-sm font-medium">Shift supervisor</p>
          <p className="text-[11px] text-muted-foreground">Sydney CBD · A$36/hr · today</p>
        </div>
      </div>
    </Stage>
  );
}
