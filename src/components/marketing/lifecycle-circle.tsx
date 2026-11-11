"use client";

import { useId, useState } from "react";
import { CalendarClock, Search, TrendingUp, UserRoundPlus } from "lucide-react";
import { cn } from "@/lib/utils";

const STAGES = [
  {
    id: "discover",
    number: "01",
    title: "Discover",
    short: "Find the right opportunities and people.",
    detail: "Job search, matching, and employer discovery use a person’s Hiring profile and availability.",
    features: ["Job search", "Matching", "Employer discovery", "Hiring availability"],
    icon: Search,
    place: "left-1/2 top-[17%] -translate-x-1/2 -translate-y-1/2",
  },
  {
    id: "connect",
    number: "02",
    title: "Connect",
    short: "Bring the right people and businesses together.",
    detail: "Applications, invitations, interviews, and offers are how someone joins a workplace.",
    features: ["Applications", "Invitations", "Interviews", "Offers"],
    icon: UserRoundPlus,
    place: "top-1/2 left-[83%] -translate-x-1/2 -translate-y-1/2",
  },
  {
    id: "manage",
    number: "03",
    title: "Manage",
    short: "Run the working relationship.",
    detail: "Teams keeps this workplace’s availability, roster, time, messages, and payroll preparation separate from Hiring.",
    features: ["Roster", "Timesheets", "Messages", "Payroll preparation"],
    icon: CalendarClock,
    place: "left-1/2 top-[83%] -translate-x-1/2 -translate-y-1/2",
  },
  {
    id: "grow",
    number: "04",
    title: "Grow",
    short: "Turn work done into the next opportunity.",
    detail: "The employment record and profile stay with the person, so the next match can use real work rather than a blank page.",
    features: ["Employment record", "Profile", "Next match"],
    icon: TrendingUp,
    place: "top-1/2 left-[17%] -translate-x-1/2 -translate-y-1/2",
  },
] as const;

type StageId = (typeof STAGES)[number]["id"];

function point(angle: number, radius: number) {
  const rad = (angle * Math.PI) / 180;
  return { x: 200 + radius * Math.cos(rad), y: 200 + radius * Math.sin(rad) };
}

function ArrowHead({ angle }: { angle: number }) {
  const rad = (angle * Math.PI) / 180;
  const tip = point(angle, 128);
  const tx = -Math.sin(rad);
  const ty = Math.cos(rad);
  const px = -ty;
  const py = tx;
  const x1 = tip.x + tx * 8;
  const y1 = tip.y + ty * 8;
  const x2 = tip.x - tx * 5 + px * 5;
  const y2 = tip.y - ty * 5 + py * 5;
  const x3 = tip.x - tx * 5 - px * 5;
  const y3 = tip.y - ty * 5 - py * 5;
  return <polygon points={`${x1},${y1} ${x2},${y2} ${x3},${y3}`} className="fill-primary" />;
}

export function LifecycleCircle() {
  const [hovered, setHovered] = useState<StageId | null>(null);
  const [selected, setSelected] = useState<StageId | null>(null);
  const detailId = useId();
  const readingId = hovered ?? selected;
  const shown = STAGES.find((stage) => stage.id === readingId);
  const expanded = selected != null && (hovered == null || hovered === selected);

  return (
    <figure className="mx-auto w-full max-w-[460px]">
      <style>{`
        @keyframes lifecycle-dash { to { stroke-dashoffset: -829; } }
        .lifecycle-dash { animation: lifecycle-dash 16s linear infinite; }
        @media (prefers-reduced-motion: reduce) {
          .lifecycle-dash { animation: none; }
        }
      `}</style>
      <div className="relative mx-auto aspect-square w-full">
        <svg viewBox="0 0 400 400" className="absolute inset-0 size-full text-border" aria-hidden>
          <circle cx="200" cy="200" r="156" fill="none" stroke="currentColor" strokeWidth="1" />
          <circle cx="200" cy="200" r="132" fill="none" className="text-primary/25" stroke="currentColor" strokeWidth="10" />
          <circle
            cx="200"
            cy="200"
            r="132"
            fill="none"
            className="lifecycle-dash text-primary"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeDasharray="28 801"
            strokeLinecap="round"
          />
          {[-45, 45, 135, 225].map((angle) => (
            <ArrowHead key={angle} angle={angle} />
          ))}
        </svg>
        <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 w-28 -translate-x-1/2 -translate-y-1/2 text-center sm:w-32">
          <p className="text-sm font-semibold tracking-[0.14em] text-navy sm:text-base">MATCHBASE</p>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground sm:text-xs">The Connected Workforce</p>
        </div>
        {STAGES.map((stage) => {
          const Icon = stage.icon;
          const isSelected = selected === stage.id;
          const isHovered = hovered === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              aria-pressed={isSelected}
              aria-controls={detailId}
              onMouseEnter={() => setHovered(stage.id)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => setSelected(stage.id)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                setSelected(stage.id);
              }}
              className={cn(
                "absolute z-10 flex size-16 flex-col items-center justify-center rounded-full border bg-surface text-navy shadow-sm transition duration-200 sm:size-[4.5rem]",
                stage.place,
                "hover:border-primary hover:bg-primary-soft hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isSelected || isHovered ? "border-primary bg-primary-soft shadow-md" : "border-border",
                isHovered && "scale-105",
              )}
            >
              <Icon className="size-4" aria-hidden />
              <span className="mt-0.5 text-[10px] font-semibold tracking-wide sm:text-[11px]">{stage.title}</span>
              <span className="sr-only">{stage.number}</span>
            </button>
          );
        })}
      </div>
      <figcaption id={detailId} aria-live="polite" className="mt-4 min-h-28 text-center">
        {shown ? (
          <div>
            <p className="text-sm font-semibold text-navy">
              <span className="text-primary">{shown.number}</span> {shown.title}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">{expanded ? shown.detail : shown.short}</p>
            {expanded ? (
              <ul className="mt-3 flex flex-wrap justify-center gap-2">
                {shown.features.map((feature) => (
                  <li key={feature} className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-foreground">
                    {feature}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-muted-foreground">
            Discover leads to Connect, then Manage, then Grow, and back to Discover.
          </p>
        )}
      </figcaption>
    </figure>
  );
}
