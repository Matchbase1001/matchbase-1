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

/** Whether the person has answered enough for the server to decide. The server checks again either way. */
export function abnChoiceComplete(view: AbnCheckView, choice: AbnChoice) {
  if (view.heldElsewhere || view.result === "inactive") return true;
  if (choice.decision === "review") return true;
  return choice.decision === "confirm" && view.result === "active" && view.match.kind !== "none" && !!choice.name;
}

export function initialAbnChoice(view: AbnCheckView): AbnChoice {
  if (view.result === "active" && view.match.kind === "likely" && view.match.matched && !view.heldElsewhere) return { decision: "confirm", name: view.match.matched };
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
  const reviewOption = (label: string) => (
    <ChoiceRadio checked={choice.decision === "review"} onChange={() => onChoice({ decision: "review", name: "" })} label={label} />
  );

  let title: string;
  let body: React.ReactNode;
  let options: React.ReactNode = null;

  if (view.heldElsewhere) {
    title = "This ABN is already on Matchbase";
    body =
      "Another organisation on Matchbase uses this ABN. If you work there, ask its account owner to add you to their team instead. If you continue, your account can save drafts but can't publish jobs until we've reviewed it.";
  } else if (view.result === "inactive") {
    title = "This ABN isn't active";
    body = `The Australian Business Register lists this ABN as ${record?.abnStatus.toLowerCase() ?? "not active"}. You can still create your account and save drafts, but you can't publish jobs until we've reviewed your business.`;
  } else if (view.result === "not_found") {
    title = "We couldn't find this ABN";
    body = "The Australian Business Register has no record of this number. Check it and try again, or continue and we'll review your business by hand.";
    options = reviewOption("Continue and ask for a manual review");
  } else if (view.result === "unavailable") {
    title = "We couldn't check your ABN just now";
    body = "The Australian Business Register didn't answer. Try again, or continue and we'll review your business by hand. Until then you can save drafts but can't publish jobs.";
    options = (
      <>
        <Button type="submit" name="intent" value="abn" variant="secondary" size="sm" className="w-full sm:w-auto" disabled={busy}>
          {busy ? "Checking…" : "Try again"}
        </Button>
        {reviewOption("Continue and ask for a manual review")}
      </>
    );
  } else if (view.match.kind === "none") {
    title = "This name doesn't match the ABN";
    body = "The ABN is active, but it's registered to a different name from the one you entered. Check your organisation name and ABN, or continue and we'll review it by hand.";
    options = reviewOption("Continue and ask for a manual review");
  } else {
    title = "Is this your organisation?";
    body =
      view.match.kind === "likely"
        ? "This looks like a match. Choose the registered name that's yours."
        : "This might be a match, but the names aren't the same. Only confirm if one of these is your organisation.";
    options = (
      <>
        {names.map((n) => (
          <ChoiceRadio key={n} checked={choice.decision === "confirm" && choice.name === n} onChange={() => onChoice({ decision: "confirm", name: n })} label={`Yes, we're ${n}`} />
        ))}
        {reviewOption("None of these. Ask for a manual review")}
      </>
    );
  }

  const confirming = choice.decision === "confirm" && !!choice.name;
  return (
    <section aria-labelledby="abn-result-title" className="space-y-3 rounded-lg border border-border bg-surface-subtle p-3 sm:p-4" data-testid="abn-result">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="abn-result-title" className="text-sm font-semibold">
          {title}
        </h3>
        {view.result === "active" && !view.heldElsewhere && view.match.kind !== "none" ? (
          <Badge tone={view.match.kind === "likely" ? "primary" : "warning"}>{view.match.kind === "likely" ? "Likely match" : "Possible match"}</Badge>
        ) : null}
      </div>
      <p className="text-sm text-muted-foreground">{body}</p>
      {record ? (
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
      <Button type="button" variant="ghost" size="sm" className="w-full sm:w-auto" onClick={onEdit}>
        Go back and edit
      </Button>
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
