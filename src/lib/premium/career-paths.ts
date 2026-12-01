import type { Candidate } from "@/lib/domain/types";

export interface CareerStep {
  title: string;
  why: string;
}

/**
 * Pathways are returned only when the candidate's own titles or headline
 * match a documented source role. No training provider is named.
 */
const PATHS: { source: RegExp; steps: CareerStep[] }[] = [
  {
    source: /retail|store manager|shop assistant|merchand/i,
    steps: [
      { title: "Store Manager", why: "Supervising a shop floor is the usual step into running one store." },
      { title: "Operations Coordinator", why: "Rosters, stock, and opening/closing duties transfer into coordinating a site." },
      { title: "Customer Success Specialist", why: "Serving customers and resolving complaints transfers into looking after an account." },
      { title: "Area Manager", why: "Running one store well is the usual base for supporting several stores." },
    ],
  },
  {
    source: /customer service|customer support|call centre|contact centre/i,
    steps: [
      { title: "Customer Success Specialist", why: "Handling customer questions is the core of looking after existing customers." },
      { title: "Team Leader", why: "Coaching other people on the same queue is a step some service roles take." },
      { title: "Operations Coordinator", why: "Following a process and keeping records transfers into coordinating work." },
    ],
  },
  {
    source: /barista|waiter|waitress|hospitality|chef|kitchen/i,
    steps: [
      { title: "Shift Supervisor", why: "Running a service period is the usual step up from a floor or bar role." },
      { title: "Venue Supervisor", why: "Opening, closing, and training new starters transfers into supervising a venue." },
    ],
  },
  {
    source: /nurse|aged care|support worker|disability/i,
    steps: [
      { title: "Senior Support Worker", why: "Hands-on care plus guiding newer colleagues is a common next title." },
      { title: "Care Coordinator", why: "Organising visits and updates for families sits next to direct care." },
    ],
  },
];

export function careerPathways(candidate: Candidate, targetTitle?: string): { matched: boolean; steps: CareerStep[]; basis: string } {
  const haystack = [candidate.headline, ...candidate.experience.map((role) => `${role.title} ${role.industry}`)].join(" \n ");
  const hit = PATHS.find((path) => path.source.test(haystack));
  if (!hit) {
    return {
      matched: false,
      steps: [],
      basis: targetTitle
        ? `No documented pathway is stored from your saved roles to ${targetTitle}. This does not mean the move is impossible.`
        : "No documented pathway is stored for the roles on your profile.",
    };
  }
  const steps = targetTitle
    ? [...hit.steps.filter((step) => step.title.toLowerCase() !== targetTitle.toLowerCase()), { title: targetTitle, why: "You chose this as a target. It is not a prediction that you will be hired." }]
    : hit.steps;
  return {
    matched: true,
    steps,
    basis: "These titles are listed because words in your saved roles match a small documented map. They are not a guarantee of the next job.",
  };
}
