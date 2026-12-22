import type { Metadata } from "next";
import { Check, ClipboardCheck, Info, Layers, UserRound } from "lucide-react";
import { MeSectionSubnav } from "@/components/shell/me-section-subnav";
import { StartIdentityVerificationButton } from "@/components/verification/start-verification-dialog";
import { IDENTITY_VERIFICATION_PRICE, identityCentreLabel } from "@/lib/profile/verification-centre";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { cn } from "@/lib/utils";
import { requireCandidate } from "@/server/auth/session";
import { getIdentityProvider } from "@/server/verification/providers";

export const metadata: Metadata = { title: "Verify my account" };

const POINTS = [
  {
    icon: UserRound,
    title: "What identity verification does",
    body: "It lets employers know you are a real user. Employers see the result. They do not see your ID or selfie.",
  },
  {
    icon: Layers,
    title: "Cost",
    body: `Identity verification costs ${IDENTITY_VERIFICATION_PRICE.label}.`,
  },
  {
    icon: ClipboardCheck,
    title: "Important to know",
    body: "You can still apply for jobs without completing verification.",
  },
];

export default async function VerifyAccountPage() {
  const { candidate } = await requireCandidate();
  const providerReady = getIdentityProvider().capabilities().configured;
  const identity = identityCentreLabel(candidate.identityVerification, providerReady);
  const identityVerified = identityIsVerified(candidate.identityVerification);
  const identityState: PreviewState = identityVerified ? "done" : identity.label === "In progress" || identity.label === "Processing" ? "progress" : "open";
  const status = statusLine({
    identityVerified,
    identityLabel: identity.label,
  });

  return (
    <>
      <MeSectionSubnav className="lg:hidden" />
      <div className="@container">
      <div className="grid items-center gap-8 @2xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <p className="text-sm font-medium text-primary">Me</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-navy">Verify my account</h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            Identity verification lets employers know you are a real user. It costs {IDENTITY_VERIFICATION_PRICE.label}. You can still apply for jobs without completing verification.
          </p>
          <ul className="mt-8 space-y-6">
            {POINTS.map((point) => (
              <li key={point.title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary">
                  <point.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-navy">{point.title}</span>
                  <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{point.body}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-8 border-t border-border pt-5">
            <p className="flex gap-2 text-sm leading-relaxed text-muted-foreground">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold text-foreground">Current status:</span> {status}
              </span>
            </p>
          </div>
          <div className="mt-6 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            <StartIdentityVerificationButton verified={identityVerified} inProgress={identityState === "progress"} />
          </div>
        </div>
        <VerifyPreview
          identity={identityState}
          identityLabel={identityState === "done" ? "Verified" : identityState === "progress" ? (identity.label === "Processing" ? "Processing" : "In progress") : identity.label === "Unsuccessful" ? "Unsuccessful" : "Not verified"}
        />
      </div>
      </div>
    </>
  );
}

type PreviewState = "done" | "progress" | "open";

function VerifyPreview({
  identity,
  identityLabel,
}: {
  identity: PreviewState;
  identityLabel: string;
}) {
  return (
    <div className="relative mx-auto w-full max-w-sm px-3 pt-6 @2xl:max-w-none" aria-hidden>
      <div className="pointer-events-none absolute -top-6 -right-2 size-28 rounded-full bg-primary-soft blur-2xl" />
      <div className="pointer-events-none absolute -bottom-8 -left-4 size-36 rounded-full bg-primary-soft blur-2xl" />
      <div className="absolute inset-x-6 top-2 bottom-3 rotate-6 rounded-[28px] bg-primary/10" />
      <div className="absolute inset-x-2 top-5 bottom-1 -rotate-3 rounded-[28px] bg-primary-soft" />
      <div className="relative rounded-[28px] border border-border/80 bg-surface p-5 shadow-xl">
        <span className="absolute -top-3 right-6 flex items-end gap-1">
          <span className="block h-4 w-1 rotate-12 rounded-full bg-primary" />
          <span className="mb-1 block h-3 w-1 -rotate-6 rounded-full bg-primary/70" />
        </span>
        <div className="flex items-center gap-3">
          <span className="grid size-12 place-items-center rounded-full bg-primary-soft text-primary">
            <UserRound className="size-5" />
          </span>
          <span className="space-y-2">
            <span className="block h-2.5 w-28 rounded-full bg-neutral-bg" />
            <span className="block h-2.5 w-16 rounded-full bg-neutral-bg" />
          </span>
        </div>
        <ul className="mt-6 space-y-3.5">
          <PreviewRow label="Identity" state={identity} status={identityLabel} />
        </ul>
      </div>
    </div>
  );
}

function PreviewRow({ label, state, status }: { label: string; state: PreviewState; status: string }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2.5 text-sm font-semibold text-navy">
        {state === "done" ? (
          <span className="grid size-4 place-items-center rounded-full bg-positive-fg text-white">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
        ) : state === "progress" ? (
          <span className="size-4 rounded-full border-2 border-primary bg-primary-soft" />
        ) : (
          <span className="size-4 rounded-full border-2 border-border" />
        )}
        {label}
      </span>
      <span
        className={cn(
          "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
          state === "done" ? "bg-positive-bg text-positive-fg" : state === "progress" ? "bg-primary-soft text-primary" : "bg-neutral-bg text-muted-foreground",
        )}
      >
        {status}
      </span>
    </li>
  );
}

function statusLine({
  identityVerified,
  identityLabel,
}: {
  identityVerified: boolean;
  identityLabel: string;
}) {
  if (identityVerified) return "Identity is confirmed.";
  if (identityLabel === "In progress" || identityLabel === "Processing") return "Identity is in progress.";
  if (identityLabel === "Unsuccessful") return "The identity check was unsuccessful.";
  return "Identity is not confirmed.";
}
