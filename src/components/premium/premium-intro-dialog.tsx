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
    id: "matches",
    eyebrow: "Paid matching from the work you have already done",
    title: "Jobs that match your skillset",
    body: "Premium looks at your skills, employment history, and experience, then targets jobs that match them. This is a paid feature.",
    points: [
      "Jobs are ranked from your saved skills and roles.",
      "Each match says why it appeared, and where the gaps are.",
      "Free job search stays available without Premium.",
    ],
    visual: MatchVisual,
  },
  {
    id: "resume",
    eyebrow: "Read the resume you already uploaded",
    title: "Resume Builder",
    body: "AI reads the resume you uploaded and gives advice and critique based on how relevant it is to the job description and the position you are applying for. You can look at that resume in the same area, then edit it yourself in Canva or wherever you usually work.",
    points: [
      "The critique uses your uploaded file and the chosen job.",
      "Your resume stays open beside the advice.",
      "Matchbase does not rewrite or replace the file.",
    ],
    visual: ResumeVisual,
  },
  {
    id: "letter",
    eyebrow: "A letter from your resume, for that job",
    title: "Cover letter generator",
    body: "Premium generates a cover letter from your resume, with the job description in mind. You can edit it, copy it, and paste it into the application.",
    points: [
      "The letter uses your resume and the job, not invented experience.",
      "Ask for a shorter, longer, or less robotic version.",
      "Copy the letter into the application cover letter box.",
    ],
    visual: LetterVisual,
  },
  {
    id: "interview",
    eyebrow: "Practise after you apply",
    title: "Interview practice",
    body: "After you apply, you can practise a realistic interview for that job. Every candidate gets 3 free interview practices per day. After that, Matchbase Premium is required.",
    points: [
      "Questions come from the job you applied to.",
      "You can ask for help with an answer.",
      "3 free practices each day, then Premium.",
    ],
    visual: InterviewVisual,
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
        <RDialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[min(92vh,820px)] w-[calc(100vw-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl focus-visible:outline-none">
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
              <Button type="button" variant="ghost" size="icon-sm" aria-label="Previous feature" onClick={() => setIndex((current) => (current === 0 ? SLIDES.length - 1 : current - 1))}>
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
                onClick={() => setIndex((current) => (current === SLIDES.length - 1 ? 0 : current + 1))}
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
    <div className="flex min-h-56 items-center justify-center rounded-2xl border border-border bg-surface px-5 py-6 md:min-h-72" aria-hidden>
      {children}
    </div>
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
          <Meter label="Employment" detail="Cafe, retail" className="premium-fill-c" width="w-3/5" />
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
        <p className="text-sm font-semibold">Uploaded resume</p>
        <p className="mt-1 text-xs text-muted-foreground">Jonah-Kim-Resume.pdf</p>
        <p className="mt-3 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Critique</p>
        <p className="premium-bullet mt-1 text-[11px] text-foreground">Name the Saturday rush the job asks for.</p>
      </div>
    </Stage>
  );
}

function LetterVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px] rounded-xl border border-border bg-background px-4 py-3.5">
        <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Cover letter</p>
        <p className="mt-2 text-sm">I have spent three years on busy cafe and retail floors...</p>
        <p className="mt-3 text-[11px] text-primary">Copy letter</p>
      </div>
    </Stage>
  );
}

function InterviewVisual() {
  return (
    <Stage>
      <div className="w-full max-w-[280px]">
        <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">Question 2 of 5</p>
        <p className="mt-2 rounded-xl border border-border bg-background px-3 py-2 text-sm">Tell us about a busy Saturday.</p>
        <div className="mt-2 rounded-xl bg-primary-soft px-3 py-2">
          <p className="premium-answer text-sm text-primary">I ran the floor through the Saturday rush.</p>
        </div>
        <p className="premium-feedback mt-2 rounded-lg border border-primary/30 bg-background px-2.5 py-1.5 text-[11px]">
          <span className="font-medium text-primary">3 free today</span>
        </p>
      </div>
    </Stage>
  );
}
