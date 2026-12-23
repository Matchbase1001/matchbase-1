import type { PremiumInterval } from "@/lib/premium/pricing";

export type { PremiumInterval };

export type PremiumStatus = "incomplete" | "active" | "past_due" | "canceled" | "expired";

/**
 * Personal job-seeker subscription. `sponsorOrgId` is reserved for a future
 * employer-sponsored plan and is never set by this product.
 * Native iOS digital subscriptions must later use StoreKit (`app_store` is
 * intentionally not a provider here). Web Apple Pay, when Apple has verified
 * the domain, is a Stripe Checkout payment method on provider `stripe`.
 */
export interface CandidateSubscription {
  id: string;
  userId: string;
  candidateId: string;
  status: PremiumStatus;
  interval: PremiumInterval;
  provider: "stripe" | "demo";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  sponsorOrgId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateInvoice {
  id: string;
  userId: string;
  subscriptionId: string;
  amountCents: number;
  currency: "AUD";
  status: "paid" | "open" | "void" | "uncollectible";
  periodLabel: string;
  stripeInvoiceId?: string;
  issuedAt: string;
}

export interface StripeEventRecord {
  id: string;
  type: string;
  processedAt: string;
}

export type ResumeTemplateId = "modern" | "corporate" | "minimal" | "creative" | "executive" | "entry";

export interface ResumeSection {
  id: string;
  heading: string;
  body: string;
}

export interface ResumeDocument {
  id: string;
  candidateId: string;
  userId: string;
  name: string;
  templateId: ResumeTemplateId;
  kind: "master" | "application";
  jobId?: string;
  summary: string;
  sections: ResumeSection[];
  /** True once the candidate edits text. Profile updates must not overwrite it. */
  customised: boolean;
  sourceProfileUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type CoverTone = "professional" | "warm" | "direct" | "confident";

export interface CoverLetter {
  id: string;
  candidateId: string;
  userId: string;
  name: string;
  jobId?: string;
  tone: CoverTone;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface InterviewTurn {
  id: string;
  role: "interviewer" | "candidate";
  text: string;
  at: string;
  feedback?: string;
}

export interface InterviewSession {
  id: string;
  candidateId: string;
  userId: string;
  jobId?: string;
  title: string;
  turns: InterviewTurn[];
  questions?: string[];
  status?: "active" | "complete";
  createdAt: string;
  updatedAt: string;
}

export interface InterviewDailyUsage {
  id: string;
  candidateId: string;
  userId: string;
  day: string;
  count: number;
  updatedAt: string;
}

export interface ResumeCritique {
  id: string;
  candidateId: string;
  userId: string;
  jobId: string;
  resumeFileName: string;
  body: string;
  createdAt: string;
}

export interface CareerGoal {
  id: string;
  candidateId: string;
  userId: string;
  targetTitle: string;
  notes: string;
  updatedAt: string;
}

export interface PremiumSearchPrefs {
  query?: string;
  industry?: string;
  title?: string;
  location?: string;
  maxCommuteKm?: number;
  minSalary?: number;
  employmentType?: string;
  arrangement?: string;
  skill?: string;
  postedWithinDays?: number;
}

export interface SavedSearch {
  id: string;
  candidateId: string;
  userId: string;
  name: string;
  query: PremiumSearchPrefs;
  createdAt: string;
}

export interface JobAlertProfile {
  id: string;
  candidateId: string;
  userId: string;
  name: string;
  paused: boolean;
  frequency: "instant" | "daily" | "weekly";
  prefs: PremiumSearchPrefs;
  notifiedJobIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface JobSignal {
  id: string;
  candidateId: string;
  jobId: string;
  kind: "viewed" | "saved" | "dismissed";
  at: string;
}

export interface AiUsage {
  id: string;
  candidateId: string;
  userId: string;
  feature: string;
  at: string;
}

/** Candidate correction of a match explanation. Does not change the numeric score. */
export interface MatchNote {
  id: string;
  candidateId: string;
  userId: string;
  jobId: string;
  category: string;
  note: string;
  createdAt: string;
}

export function subscriptionGrantsPremium(sub: CandidateSubscription | undefined, now = new Date()): boolean {
  if (!sub || sub.status !== "active") return false;
  return new Date(sub.currentPeriodEnd).getTime() > now.getTime();
}
