"use client";

import { useEffect, useId, useRef, useState } from "react";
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

const RADIUS = 132;
const STROKE = 14;
/** One quadrant: the lit arc always fills the span from one checkpoint to the next. */
const SEGMENT = 25;
const LOOP = 100;
const DURATION = 18;
/** Share of the loop the glow fades across on either side of the checkpoint. */
const GLOW_WINDOW = 0.055;

/**
 * The circle stroke starts at 3 o'clock and runs clockwise. The lit arc is one
 * quadrant long, so its leading edge arrives at Manage, Grow, Discover, Connect.
 */
const LEADING_EDGE: Record<StageId, number> = {
  manage: 0,
  grow: 0.25,
  discover: 0.5,
  connect: 0.75,
};

function glowAmount(progress: number, peak: number) {
  let distance = Math.abs(progress - peak);
  if (distance > 0.5) distance = 1 - distance;
  if (distance >= GLOW_WINDOW) return 0;
  const linear = 1 - distance / GLOW_WINDOW;
  return linear * linear * (3 - 2 * linear);
}

export function LifecycleCircle() {
  const [hovered, setHovered] = useState<StageId | null>(null);
  const [focused, setFocused] = useState<StageId | null>(null);
  const [selected, setSelected] = useState<StageId | null>(null);
  const rootRef = useRef<HTMLElement>(null);
  const detailId = useId();
  const readingId = hovered ?? focused ?? selected;
  const shown = STAGES.find((stage) => stage.id === readingId);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) {
      root.dataset.reduced = "true";
      return;
    }

    const nodes = new Map<StageId, HTMLElement>();
    for (const stage of STAGES) {
      const node = root.querySelector<HTMLElement>(`[data-stage="${stage.id}"]`);
      if (node) nodes.set(stage.id, node);
    }
    const comets = root.querySelectorAll<SVGCircleElement>(".lifecycle-comet");
    let frame = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const progress = ((now - start) / (DURATION * 1000)) % 1;
      const offset = (-progress * LOOP).toFixed(3);
      comets.forEach((comet) => {
        comet.style.strokeDashoffset = offset;
      });
      for (const stage of STAGES) {
        nodes.get(stage.id)?.style.setProperty("--sweep-glow", glowAmount(progress, LEADING_EDGE[stage.id]).toFixed(3));
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <figure ref={rootRef} className="lifecycle mx-auto w-full max-w-[460px]">
      <style>{`
        .lifecycle button.lifecycle-node {
          --node-glow: var(--sweep-glow, 0);
          border-color: color-mix(in srgb, var(--primary) calc(var(--node-glow) * 100%), var(--border));
          background-color: color-mix(in srgb, var(--primary-soft) calc(var(--node-glow) * 100%), var(--surface));
          box-shadow:
            0 0 0 calc(var(--node-glow) * 1px) color-mix(in srgb, var(--primary) 85%, transparent),
            0 0 0 calc(var(--node-glow) * 8px) color-mix(in srgb, var(--primary) 22%, transparent),
            0 0 calc(var(--node-glow) * 32px) color-mix(in srgb, var(--primary) calc(var(--node-glow) * 75%), transparent);
          transition: border-color 180ms ease, background-color 180ms ease, scale 180ms ease;
        }
        .lifecycle button.lifecycle-node.is-active {
          --node-glow: 1;
        }
        @keyframes lifecycle-copy-in {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: none; }
        }
        .lifecycle-copy { animation: lifecycle-copy-in 180ms ease; }
        @media (prefers-reduced-motion: reduce) {
          .lifecycle-comet { display: none; }
          .lifecycle-copy { animation: none; }
        }
      `}</style>
      <div className="relative mx-auto aspect-square w-full">
        <svg viewBox="0 0 400 400" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
          <circle cx="200" cy="200" r={RADIUS} fill="none" className="text-primary/20" stroke="currentColor" strokeWidth={STROKE} />
          <circle
            className="lifecycle-comet text-primary"
            cx="200"
            cy="200"
            r={RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={STROKE}
            strokeLinecap="round"
            pathLength={LOOP}
            strokeDasharray={`${SEGMENT} ${LOOP - SEGMENT}`}
          />
        </svg>
        <div className="pointer-events-none absolute top-1/2 left-1/2 z-10 w-28 -translate-x-1/2 -translate-y-1/2 text-center sm:w-32">
          <p className="text-sm font-semibold tracking-[0.14em] text-navy sm:text-base">MATCHBASE</p>
          <p className="mt-1 text-[11px] leading-snug text-muted-foreground sm:text-xs">The Connected Workforce</p>
        </div>
        {STAGES.map((stage) => {
          const Icon = stage.icon;
          const isPointed = readingId === stage.id;
          return (
            <button
              key={stage.id}
              type="button"
              data-stage={stage.id}
              aria-pressed={selected === stage.id}
              aria-controls={detailId}
              onMouseEnter={() => setHovered(stage.id)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setFocused(stage.id)}
              onBlur={() => setFocused(null)}
              onClick={() => setSelected(stage.id)}
              className={cn(
                "lifecycle-node absolute z-10 flex size-16 flex-col items-center justify-center rounded-full border text-navy sm:size-[4.5rem]",
                stage.place,
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isPointed && "is-active scale-105",
              )}
            >
              <Icon className="size-4" aria-hidden />
              <span className="mt-0.5 text-[10px] font-semibold tracking-wide sm:text-[11px]">{stage.title}</span>
              <span className="sr-only">{stage.number}</span>
            </button>
          );
        })}
      </div>
      <figcaption id={detailId} aria-live="polite" className="mt-4 min-h-44 text-center">
        {shown ? (
          <div key={shown.id} className="lifecycle-copy">
            <p className="text-sm font-semibold text-navy">
              <span className="text-primary">{shown.number}</span> {shown.title}
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm font-medium text-foreground">{shown.short}</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">{shown.detail}</p>
            <ul className="mt-3 flex flex-wrap justify-center gap-2">
              {shown.features.map((feature) => (
                <li key={feature} className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-foreground">
                  {feature}
                </li>
              ))}
            </ul>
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
