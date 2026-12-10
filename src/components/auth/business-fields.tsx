"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { WORKPLACE_INDUSTRIES } from "@/lib/workforce/industry-awards";
import { AbnResultPanel, abnMatchConfirmed, initialAbnChoice, type AbnChoice } from "@/components/auth/abn-result-panel";
import { normaliseAbn } from "@/lib/abn/format";
import type { AbnCheckView } from "@/lib/abn/types";

/** Employer business details (organisation, ABN, trading name, workplace) plus the latest ABR check result from the server. */
export function useBusinessFields(serverView: AbnCheckView | undefined) {
  const [organisation, setOrganisation] = useState("");
  const [abn, setAbn] = useState("");
  const [differentTradingName, setDifferentTradingName] = useState(false);
  const [tradingName, setTradingName] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [industry, setIndustry] = useState("");
  const [view, setView] = useState<AbnCheckView | null>(null);
  const [choice, setChoice] = useState<AbnChoice>({ decision: "", name: "" });
  const [editing, setEditing] = useState(false);
  if (serverView && serverView !== view) {
    setView(serverView);
    setChoice(initialAbnChoice(serverView));
    setEditing(false);
  }

  const typedTradingName = differentTradingName ? tradingName.trim() : "";
  const fresh =
    !!view &&
    !editing &&
    view.checkedFor.abn === normaliseAbn(abn) &&
    view.checkedFor.organisation === organisation.trim() &&
    view.checkedFor.tradingName === typedTradingName;

  const freshView = fresh ? view : null;

  return {
    organisation,
    setOrganisation,
    abn,
    setAbn,
    differentTradingName,
    setDifferentTradingName,
    tradingName,
    setTradingName,
    workplace,
    setWorkplace,
    industry,
    setIndustry,
    choice,
    setChoice,
    setEditing,
    freshView,
    /** Confirmed ABR name match for the current org + ABN (create / continue gate). */
    ready: !!freshView && abnMatchConfirmed(freshView, choice),
  };
}

export type BusinessFieldsState = ReturnType<typeof useBusinessFields>;

export function BusinessFields({
  biz,
  fe,
  dismiss,
  pending,
}: {
  biz: BusinessFieldsState;
  fe: Record<string, string>;
  dismiss: (field: string) => void;
  pending: boolean;
}) {
  return (
    <>
      <Field label="Organisation name" htmlFor="organisation" error={fe.organisation} required>
        <Input
          id="organisation"
          name="organisation"
          autoComplete="organization"
          value={biz.organisation}
          onChange={(e) => {
            biz.setOrganisation(e.target.value);
            dismiss("organisation");
          }}
          aria-invalid={!!fe.organisation}
        />
      </Field>
      <Field label="Australian Business Number (ABN)" htmlFor="abn" error={fe.abn} hint="11 digits. Verify it against the Australian Business Register." required>
        <Input
          id="abn"
          name="abn"
          inputMode="numeric"
          autoComplete="off"
          placeholder="12 345 678 901"
          value={biz.abn}
          onChange={(e) => {
            biz.setAbn(e.target.value);
            dismiss("abn");
            dismiss("abnDecision");
          }}
          aria-invalid={!!fe.abn}
        />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={biz.differentTradingName}
          onChange={(e) => biz.setDifferentTradingName(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span>We trade under a different name</span>
      </label>
      {biz.differentTradingName ? (
        <Field label="Trading name" htmlFor="tradingName" error={fe.tradingName} hint="The name customers know you by, if it's different from your organisation name.">
          <Input
            id="tradingName"
            name="tradingName"
            value={biz.tradingName}
            onChange={(e) => {
              biz.setTradingName(e.target.value);
              dismiss("tradingName");
            }}
            aria-invalid={!!fe.tradingName}
          />
        </Field>
      ) : null}
      <Field
        label="Industry"
        htmlFor="industry"
        error={fe.industry}
        required
        hint="Required. Employees take their break rules from the Fair Work award for this industry. The ATO does not set break times."
      >
        <Select
          id="industry"
          name="industry"
          required
          value={biz.industry}
          onChange={(e) => {
            biz.setIndustry(e.target.value);
            dismiss("industry");
          }}
          aria-invalid={!!fe.industry}
        >
          <option value="">Choose an industry</option>
          {WORKPLACE_INDUSTRIES.map((industry) => (
            <option key={industry.id} value={industry.id}>
              {industry.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Workplace or store (optional)" htmlFor="workplace" error={fe.workplace} hint="For example, Sydney CBD store. It's kept separate from your business details.">
        <Input
          id="workplace"
          name="workplace"
          value={biz.workplace}
          onChange={(e) => {
            biz.setWorkplace(e.target.value);
            dismiss("workplace");
          }}
          aria-invalid={!!fe.workplace}
        />
      </Field>
      {biz.freshView ? (
        <>
          <input type="hidden" name="abnDecision" value={biz.choice.decision} />
          <input type="hidden" name="abnName" value={biz.choice.decision === "confirm" ? biz.choice.name : ""} />
          <AbnResultPanel
            view={biz.freshView}
            choice={biz.choice}
            onChoice={(c) => {
              biz.setChoice(c);
              dismiss("abnDecision");
            }}
            onEdit={() => {
              biz.setEditing(true);
              document.getElementById("abn")?.focus();
            }}
            error={fe.abnDecision}
            busy={pending}
          />
        </>
      ) : (
        <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
          <p className="text-sm text-muted-foreground">Enter your organisation name and ABN, then verify them against the Australian Business Register.</p>
          <Button type="submit" name="intent" value="abn" variant="secondary" className="w-full sm:w-auto" disabled={pending}>
            {pending ? "Verifying…" : "Verify ABN"}
          </Button>
        </div>
      )}
    </>
  );
}
