"use client";

import { CircleAlert, Info } from "lucide-react";
import { formatAbn } from "@/lib/abn/format";
import { officialNames } from "@/lib/abn/name-match";
import type { AbnCheckView } from "@/lib/abn/types";
import type { AbnDecision } from "@/lib/abn/decide";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface AbnChoice {
  decision: AbnDecision | "";
  name: string;
}

/**
 * Create-account gate: only a confirmed active ABR name match unlocks signup.
 * Manual review / inactive / held-elsewhere do not count.
 */
export function abnMatchConfirmed(view: AbnCheckView, choice: AbnChoice) {
  return (
    !view.heldElsewhere &&
    choice.decision === "confirm" &&
    view.result === "active" &&
    view.match.kind !== "none" &&
    !!choice.name
  );
}

/** @deprecated Prefer abnMatchConfirmed for create gating. */
export function abnChoiceComplete(view: AbnCheckView, choice: AbnChoice) {
  return abnMatchConfirmed(view, choice);
}

export function initialAbnChoice(view: AbnCheckView): AbnChoice {
  if (view.result === "active" && view.match.kind === "likely" && view.match.matched && !view.heldElsewhere) {
    return { decision: "confirm", name: view.match.matched };
  }
  return { decision: "", name: "" };
}

export function AbnResultPanel({
  view,
  choice,
  onChoice,
  onEdit,
  error,
  busy,
}: {
  view: AbnCheckView;
  choice: AbnChoice;
  onChoice: (choice: AbnChoice) => void;
  onEdit: () => void;
  error?: string;
  busy: boolean;
}) {
  const record = view.record;
  const names = record ? officialNames(record) : [];

  let title: string;
  let body: React.ReactNode;
  let options: React.ReactNode = null;
  let retry = false;

  if (view.heldElsewhere) {
    title = "This ABN is already verified on Matchbase";
    body =
      "A verified organisation already uses this ABN. Ask that organisation's owner to add you, or edit the ABN and try again with your own business details.";
    retry = true;
  } else if (view.result === "inactive") {
    title = "This ABN isn't active";
    body = `The Australian Business Register lists this ABN as ${record?.abnStatus.toLowerCase() ?? "not active"}. Check the number and verify again with an active ABN.`;
    retry = true;
  } else if (view.result === "not_found") {
    title = "We couldn't find this ABN";
    body = "The Australian Business Register has no record of this number. Check the digits and verify again.";
    retry = true;
  } else if (view.result === "unavailable") {
    const notConfigured = view.unavailableReason === "not_configured";
    const showDevHint = notConfigured && process.env.NODE_ENV === "development";
    title = "We couldn't check your ABN just now";
    body = showDevHint ? (
      <>
        Live ABR lookup is off — set <code className="rounded bg-surface px-1 font-mono text-[12px]">ABR_GUID</code> in{" "}
        <code className="rounded bg-surface px-1 font-mono text-[12px]">.env.local</code> (free from{" "}
        <a
          href="https://abr.business.gov.au/Tools/WebServices"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-primary underline-offset-2 hover:underline"
        >
          abr.business.gov.au/Tools/WebServices
        </a>
        ) and restart, then verify again.
      </>
    ) : view.unavailableReason === "timeout" ? (
      "The Australian Business Register timed out. Wait a moment and verify again."
    ) : (
      "The Australian Business Register didn't answer. Verify again in a moment."
    );
    retry = true;
  } else if (view.match.kind === "none") {
    title = "Organisation name doesn't match this ABN";
    body =
      "That organisation name isn't close enough to the name on the Australian Business Register for this ABN (needs about 80% similarity). Edit the name or ABN and verify again — we only show the registered business when the names match.";
    retry = true;
  } else {
    title = "Is this your organisation?";
    body =
      view.match.kind === "likely"
        ? "This looks like a match. Confirm the registered name that's yours to continue."
        : "This might be a match, but the names aren't identical. Only confirm if one of these is your organisation.";
    options = (
      <>
        {names.map((n) => (
          <ChoiceRadio
            key={n}
            checked={choice.decision === "confirm" && choice.name === n}
            onChange={() => onChoice({ decision: "confirm", name: n })}
            label={`Yes, we're ${n}`}
          />
        ))}
      </>
    );
  }

  const confirming = abnMatchConfirmed(view, choice);
  return (
    <section aria-labelledby="abn-result-title" className="space-y-3 rounded-lg border border-border bg-surface-subtle p-3 sm:p-4" data-testid="abn-result">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="abn-result-title" className="text-sm font-semibold">
          {title}
        </h3>
        {view.result === "active" && !view.heldElsewhere && view.match.kind !== "none" ? (
          <Badge tone={view.match.kind === "likely" ? "primary" : "warning"}>{view.match.kind === "likely" ? "Likely match" : "Possible match"}</Badge>
        ) : null}
        {confirming ? <Badge tone="positive">ABN verified</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">{body}</p>
      {/* Only reveal ABR entity details when the typed name is ≥80% similar. */}
      {record && view.match.kind !== "none" ? (
        <dl className="grid gap-x-4 gap-y-1 rounded-md border border-border bg-surface px-3 py-2 text-sm sm:grid-cols-[auto_1fr]">
          <dt className="text-muted-foreground">ABN</dt>
          <dd className="font-mono">{formatAbn(record.abn)}</dd>
          <dt className="text-muted-foreground">Legal name</dt>
          <dd className="font-medium">{record.legalName}</dd>
          <dt className="text-muted-foreground">Entity type</dt>
          <dd>{record.entityType || "Not listed"}</dd>
          <dt className="text-muted-foreground">ABN status</dt>
          <dd>{record.abnStatus}</dd>
          {record.businessNames.length ? (
            <>
              <dt className="text-muted-foreground">Business names</dt>
              <dd>{record.businessNames.join(", ")}</dd>
            </>
          ) : null}
        </dl>
      ) : (
        <p className="text-sm">
          ABN <span className="font-mono">{formatAbn(view.abn)}</span>
        </p>
      )}
      {options ? (
        <fieldset className="space-y-2">
          <legend className="sr-only">{title}</legend>
          {options}
        </fieldset>
      ) : null}
      {confirming ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Job ads show the name you entered. We keep {record?.legalName ?? "the legal name"} as your legal name.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-danger-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {retry ? (
          <Button type="submit" name="intent" value="abn" variant="secondary" size="sm" className="w-full sm:w-auto" disabled={busy}>
            {busy ? "Verifying…" : "Verify ABN again"}
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={onEdit}>
          Go back and edit
        </Button>
      </div>
    </section>
  );
}

function ChoiceRadio({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-ring",
        checked ? "border-primary bg-primary-soft/50" : "border-border bg-surface hover:border-border-strong",
      )}
    >
      <input type="radio" name="abnChoice" checked={checked} onChange={onChange} className="mt-0.5 size-4 accent-[var(--primary)]" />
      <span>{label}</span>
    </label>
  );
}
