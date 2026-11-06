"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import type {
  ClassificationChange,
  ContractPolicy,
  InstrumentConfirmation,
  InstrumentEmploymentCategory,
  InstrumentKind,
} from "@/lib/domain/workforce";
import { approveClassificationChange, confirmEmployeeInstrument } from "@/server/actions/instrument";

const CLASSIFICATIONS = [
  { id: "retail_level_1", label: "Retail Employee Level 1" },
  { id: "retail_level_2", label: "Retail Employee Level 2" },
  { id: "retail_level_3", label: "Retail Employee Level 3" },
  { id: "retail_level_4", label: "Retail Employee Level 4" },
  { id: "retail_level_5", label: "Retail Employee Level 5" },
  { id: "retail_level_6", label: "Retail Employee Level 6" },
  { id: "retail_level_7", label: "Retail Employee Level 7" },
  { id: "retail_level_8", label: "Retail Employee Level 8" },
];

export function InstrumentConfirmationForm({
  employeeId,
  confirmation,
  policy,
  changes,
  canEdit,
  canEditPay = false,
}: {
  employeeId: string;
  confirmation?: InstrumentConfirmation;
  policy?: ContractPolicy;
  changes?: ClassificationChange[];
  canEdit: boolean;
  /** Payroll data permission. Roster editing can confirm coverage and must not see or write pay. */
  canEditPay?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<InstrumentKind>(confirmation?.kind ?? "unresolved");
  const [category, setCategory] = useState<InstrumentEmploymentCategory>(confirmation?.employmentCategory ?? "part_time");
  const [classificationId, setClassificationId] = useState(confirmation?.classificationId ?? "retail_level_1");
  const [shiftwork, setShiftwork] = useState(Boolean(confirmation?.shiftwork));
  const [effectiveFrom, setEffectiveFrom] = useState(confirmation?.effectiveFrom ?? "");
  const [notes, setNotes] = useState(confirmation?.supportingNotes ?? "");
  const [policyKind, setPolicyKind] = useState<ContractPolicy["kind"]>(policy?.kind ?? "award_minimum");
  const [agreed, setAgreed] = useState(policy?.agreedHourlyCents != null ? String(policy.agreedHourlyCents / 100) : "");
  const [extraDollars, setExtraDollars] = useState(policy?.extraCents != null ? String(policy.extraCents / 100) : "");
  const [extraPercent, setExtraPercent] = useState(policy?.extraPercentBps != null ? String(policy.extraPercentBps / 100) : "");

  const summary = describe(confirmation, policy);

  function save() {
    const agreedHourlyCents = agreed.trim() ? Math.round(Number(agreed) * 100) : undefined;
    const extraCents = extraDollars.trim() ? Math.round(Number(extraDollars) * 100) : undefined;
    const extraPercentBps = extraPercent.trim() ? Math.round(Number(extraPercent) * 100) : undefined;
    start(async () => {
      const res = await confirmEmployeeInstrument(employeeId, {
        kind: kind as InstrumentConfirmation["kind"],
        awardCode: kind === "modern_award" ? "MA000004" : undefined,
        classificationId: kind === "modern_award" ? classificationId : undefined,
        employmentCategory: kind === "unresolved" ? undefined : category,
        shiftwork,
        effectiveFrom,
        supportingNotes: notes,
        policyKind,
        agreedHourlyCents,
        extraCents,
        extraPercentBps,
      });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Coverage recorded");
        router.refresh();
      }
    });
  }

  function approveChange() {
    const agreedHourlyCents = agreed.trim() ? Math.round(Number(agreed) * 100) : undefined;
    const extraCents = extraDollars.trim() ? Math.round(Number(extraDollars) * 100) : undefined;
    const extraPercentBps = extraPercent.trim() ? Math.round(Number(extraPercent) * 100) : undefined;
    start(async () => {
      const res = await approveClassificationChange(employeeId, {
        effectiveFrom,
        classificationId,
        employmentCategory: category,
        shiftwork,
        reason: notes || "Classification change",
        policyKind,
        agreedHourlyCents,
        extraCents,
        extraPercentBps,
      });
      if (!res.ok) toast.error(res.error);
      else {
        toast.success("Classification change recorded");
        router.refresh();
      }
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Award and classification</CardTitle>
        <p className="text-sm text-muted-foreground">{summary}</p>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Coverage is only what you confirm. A job title does not select an award. The Fair Work pay database is not connected, so a minimum rate stays unresolved until a validated import exists. An agreed rate you type is kept and is not a guessed award rate.
        </p>
        {canEdit ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Arrangement" htmlFor="instrument-kind">
                <Select id="instrument-kind" value={kind} onChange={(e) => setKind(e.target.value as InstrumentKind)}>
                  <option value="unresolved">Not confirmed</option>
                  <option value="modern_award">Modern award MA000004</option>
                  <option value="enterprise_agreement">Enterprise agreement</option>
                  <option value="other">Other arrangement</option>
                </Select>
              </Field>
              <Field label="Category" htmlFor="instrument-category">
                <Select id="instrument-category" value={category} onChange={(e) => setCategory(e.target.value as InstrumentEmploymentCategory)}>
                  <option value="full_time">Full time</option>
                  <option value="part_time">Part time</option>
                  <option value="casual">Casual</option>
                  <option value="apprentice">Apprentice</option>
                  <option value="trainee">Trainee</option>
                  <option value="junior">Junior</option>
                </Select>
              </Field>
              <Field label="Classification" htmlFor="instrument-class">
                <Select id="instrument-class" value={classificationId} onChange={(e) => setClassificationId(e.target.value)}>
                  {CLASSIFICATIONS.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Effective from" htmlFor="instrument-from">
                <Input id="instrument-from" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
              </Field>
              {canEditPay ? (
                <Field label="Contractual policy" htmlFor="instrument-policy">
                  <Select id="instrument-policy" value={policyKind} onChange={(e) => setPolicyKind(e.target.value as ContractPolicy["kind"])}>
                    <option value="award_minimum">Supported minimum, when validated</option>
                    <option value="fixed_agreed">Fixed agreed hourly rate</option>
                    <option value="minimum_plus_cents">Minimum plus a fixed amount</option>
                    <option value="minimum_plus_percent">Minimum plus a percentage</option>
                  </Select>
                </Field>
              ) : null}
              {canEditPay && policyKind === "fixed_agreed" ? (
                <Field label="Agreed hourly rate (AUD)" htmlFor="instrument-rate">
                  <Input id="instrument-rate" inputMode="decimal" value={agreed} onChange={(e) => setAgreed(e.target.value)} />
                </Field>
              ) : null}
              {canEditPay && policyKind === "minimum_plus_cents" ? (
                <Field label="Extra amount (AUD per hour)" htmlFor="instrument-extra">
                  <Input id="instrument-extra" inputMode="decimal" value={extraDollars} onChange={(e) => setExtraDollars(e.target.value)} />
                </Field>
              ) : null}
              {canEditPay && policyKind === "minimum_plus_percent" ? (
                <Field label="Extra percent" htmlFor="instrument-percent">
                  <Input id="instrument-percent" inputMode="decimal" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} />
                </Field>
              ) : null}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={shiftwork} onChange={(e) => setShiftwork(e.target.checked)} />
              Award-defined shiftwork. Ordinary retail breaks and rates will not be applied.
            </label>
            <Field label="Duties and why this instrument fits" htmlFor="instrument-notes">
              <Input id="instrument-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={pending} onClick={save}>
                {pending ? "Saving…" : "Save coverage"}
              </Button>
              {canEditPay ? (
                <Button type="button" variant="secondary" disabled={pending || !confirmation || confirmation.reviewStatus !== "confirmed"} onClick={approveChange}>
                  Record classification change
                </Button>
              ) : (
                <p className="text-sm text-muted-foreground">Pay policy and classification changes need payroll access. Coverage can be confirmed without seeing the wage.</p>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">You can view this confirmation. Changing it needs roster or payroll access.</p>
        )}
        {canEditPay && changes?.length ? (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {changes.map((change) => (
              <li key={change.id}>
                From {change.effectiveFrom}: {change.classificationId}
                {change.temporaryHigherDuties ? " · higher duties not calculated" : ""} · {change.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

function describe(confirmation?: InstrumentConfirmation, policy?: ContractPolicy): string {
  if (!confirmation || confirmation.reviewStatus !== "confirmed") {
    return "Coverage is unresolved. No award rate or break table is applied from the job title.";
  }
  const policyLabel =
    policy?.kind === "fixed_agreed" && policy.agreedHourlyCents != null
      ? `Agreed rate $${(policy.agreedHourlyCents / 100).toFixed(2)}.`
      : "No live minimum is attached.";
  if (confirmation.kind === "enterprise_agreement") return `Enterprise agreement confirmed from ${confirmation.effectiveFrom}. Award rates are not applied. ${policyLabel}`;
  if (confirmation.kind === "other") return `Another arrangement is confirmed from ${confirmation.effectiveFrom}. ${policyLabel}`;
  const classification = CLASSIFICATIONS.find((item) => item.id === confirmation.classificationId)?.label ?? "classification not set";
  const category =
    confirmation.employmentCategory === "full_time"
      ? "full time"
      : confirmation.employmentCategory === "part_time"
        ? "part time"
        : confirmation.employmentCategory === "casual"
          ? "casual"
          : confirmation.employmentCategory === "apprentice" || confirmation.employmentCategory === "trainee" || confirmation.employmentCategory === "junior"
            ? confirmation.employmentCategory
            : "category not set";
  const [year, month, day] = confirmation.effectiveFrom.split("-");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const when = year && month && day ? `${Number(day)} ${months[Number(month) - 1] ?? month} ${year}` : confirmation.effectiveFrom;
  return `MA000004 ${classification}, ${category}, from ${when}. ${policyLabel}`;
}
