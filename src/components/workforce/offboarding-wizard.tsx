"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { OFFBOARDING_STEP_KEYS, type OffboardingStepKey } from "@/lib/domain/workforce";
import { OFFBOARDING_STEP_LABELS } from "@/lib/workforce/offboarding";
import {
  executeOffboardingCase,
  previewOffboardingCase,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import type { WhatChangesPreview } from "@/lib/workforce/what-changes";
import { WhatChangesPanel } from "@/components/workforce/what-changes-panel";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { Sheet, SheetContent } from "@/components/ui/overlay";

const REASONS = [
  { value: "voluntary_cessation", label: "Voluntary cessation" },
  { value: "ill_health", label: "Ill health" },
  { value: "deceased", label: "Deceased" },
  { value: "redundancy", label: "Redundancy" },
  { value: "dismissal", label: "Dismissal" },
  { value: "contract_cessation", label: "Contract cessation" },
  { value: "transfer", label: "Transfer" },
] as const;

const STEPS = OFFBOARDING_STEP_KEYS;

export function OffboardingWizardTrigger({
  employeeId,
  employeeName,
  canOffboard,
}: {
  employeeId: string;
  employeeName: string;
  canOffboard: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!canOffboard) return null;

  function openWizard() {
    start(async () => {
      const res = await startOffboardingCase({ employeeId });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setCaseId(res.data!.caseId);
      setOpen(true);
    });
  }

  return (
    <>
      <Button type="button" variant="secondary" size="sm" disabled={pending} onClick={openWizard} data-testid="start-offboarding">
        {pending ? "Opening…" : "End employment"}
      </Button>
      {caseId ? (
        <OffboardingWizardSheet
          open={open}
          onOpenChange={setOpen}
          caseId={caseId}
          employeeName={employeeName}
        />
      ) : null}
    </>
  );
}

function OffboardingWizardSheet({
  open,
  onOpenChange,
  caseId,
  employeeName,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  caseId: string;
  employeeName: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [stepIdx, setStepIdx] = useState(0);
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState<(typeof REASONS)[number]["value"]>("voluntary_cessation");
  const [disposition, setDisposition] = useState<"withdraw_future" | "keep_as_is">("withdraw_future");
  const [pendingRequestsNote, setPendingRequestsNote] = useState("Reviewed — decline open leave/extra hours on execute");
  const [outstandingTimeNote, setOutstandingTimeNote] = useState("Outstanding timesheets will remain for payroll review");
  const [documentsNote, setDocumentsNote] = useState("Returnables / equipment noted");
  const [finalPayNote, setFinalPayNote] = useState("Final pay to be reviewed in the next pay run — payslips kept");
  const [accessConfirmed, setAccessConfirmed] = useState(false);
  const [retainMembership, setRetainMembership] = useState(false);
  const [whatChanges, setWhatChanges] = useState<WhatChangesPreview | null>(null);
  const [diverged, setDiverged] = useState<string[] | undefined>(undefined);

  const step = STEPS[stepIdx]!;
  const isLastStep = stepIdx >= STEPS.length - 1;

  function clearWhatChanges() {
    setWhatChanges(null);
    setDiverged(undefined);
  }

  function loadWhatChanges() {
    start(async () => {
      const saved = await saveCurrentStep(false);
      if (!saved.ok) {
        toast.error(saved.error);
        return;
      }
      const res = await previewOffboardingCase(caseId, whatChanges?.plannedFingerprint);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setWhatChanges(res.data!.whatChanges);
      setDiverged(res.data!.whatChangesStillValid === false ? res.data!.whatChangesDiverged : undefined);
    });
  }

  function saveCurrentStep(done: boolean) {
    return updateOffboardingCase({
      caseId,
      effectiveEndDate: endDate,
      reason,
      futureShiftsDisposition: disposition,
      retainOrgMembership: retainMembership,
      pendingRequestsNote,
      outstandingTimeNote,
      documentsNote,
      finalPayReviewNote: finalPayNote,
      accessRevocationConfirmed: accessConfirmed,
      markStepDone: done ? step : undefined,
    });
  }

  async function next() {
    const res = await saveCurrentStep(true);
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    if (stepIdx < STEPS.length - 1) setStepIdx((i) => i + 1);
    return true;
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title={`End employment · ${employeeName}`}
        description="Guided offboarding — this terminates employment. It is not the same as hiding someone from a list."
        side="right"
        className="sm:max-w-xl [&>div:first-child]:px-6"
      >
        <div className="space-y-6 px-6 py-6">
        <ol className="grid grid-cols-2 gap-2" aria-label="Offboarding steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                className={`w-full rounded-lg px-3 py-2 text-left text-xs font-medium leading-snug ${i === stepIdx ? "bg-primary text-primary-foreground" : i < stepIdx ? "bg-positive-bg text-positive-fg" : "bg-surface-subtle text-muted-foreground"}`}
                onClick={() => setStepIdx(i)}
              >
                {i + 1}. {OFFBOARDING_STEP_LABELS[s as OffboardingStepKey]}
              </button>
            </li>
          ))}
        </ol>

        <div className="space-y-4 text-sm">
          {step === "effectiveEndDate" ? (
            <Field label="Effective end date" htmlFor="off-end" required>
              <Input
                id="off-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  clearWhatChanges();
                }}
              />
            </Field>
          ) : null}
          {step === "reason" ? (
            <Field label="Reason" htmlFor="off-reason" required>
              <Select id="off-reason" value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
                {REASONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {step === "futureShifts" ? (
            <Field label="Future shifts" htmlFor="off-shifts">
              <Select
                id="off-shifts"
                value={disposition}
                onChange={(e) => {
                  setDisposition(e.target.value as typeof disposition);
                  clearWhatChanges();
                }}
              >
                <option value="withdraw_future">Withdraw future assignments (including confirmed)</option>
                <option value="keep_as_is">Do not auto-withdraw (handle manually)</option>
              </Select>
            </Field>
          ) : null}
          {step === "pendingRequests" ? (
            <Field label="Pending requests" htmlFor="off-pending">
              <Input id="off-pending" value={pendingRequestsNote} onChange={(e) => setPendingRequestsNote(e.target.value)} />
            </Field>
          ) : null}
          {step === "outstandingTime" ? (
            <Field label="Outstanding time" htmlFor="off-time">
              <Input id="off-time" value={outstandingTimeNote} onChange={(e) => setOutstandingTimeNote(e.target.value)} />
            </Field>
          ) : null}
          {step === "documents" ? (
            <Field label="Documents & returnables" htmlFor="off-docs">
              <Input id="off-docs" value={documentsNote} onChange={(e) => setDocumentsNote(e.target.value)} />
            </Field>
          ) : null}
          {step === "finalPayReview" ? (
            <Field label="Final pay review" htmlFor="off-pay" hint="Historical payslips are always retained.">
              <Input id="off-pay" value={finalPayNote} onChange={(e) => setFinalPayNote(e.target.value)} />
            </Field>
          ) : null}
          {step === "accessRevocation" ? (
            <div className="space-y-3">
              <label className="flex items-start gap-3 rounded-lg border border-border bg-surface-subtle/50 p-3">
                <Checkbox checked={accessConfirmed} onCheckedChange={(c) => setAccessConfirmed(c === true)} />
                <span>
                  <span className="font-medium">Confirm access revocation</span>
                  <span className="block text-xs text-muted-foreground">
                    Ending employment revokes workplace access and removes organisation membership unless you deliberately retain it as an authorised exception. Historical payslips stay available.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-3 rounded-lg border border-border bg-surface-subtle/50 p-3">
                <Checkbox
                  checked={retainMembership}
                  onCheckedChange={(c) => {
                    setRetainMembership(c === true);
                    clearWhatChanges();
                  }}
                />
                <span>
                  <span className="font-medium">Retain organisation membership</span>
                  <span className="block text-xs text-muted-foreground">
                    Only for people who remain separately authorised (for example a hiring manager). Leave unchecked to revoke membership with employment.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

          {isLastStep ? (
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs text-muted-foreground">
                Preview people, shifts, open requests, pay drafts, access, and notifications before execute. Durable progress/lease recovery is unchanged.
              </p>
              <Button type="button" size="sm" variant="secondary" disabled={pending || !accessConfirmed} onClick={loadWhatChanges}>
                Preview What changes?
              </Button>
              {whatChanges ? <WhatChangesPanel preview={whatChanges} diverged={diverged} /> : null}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-border pt-5">
          {stepIdx > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setStepIdx((i) => i - 1)}>
              Back
            </Button>
          ) : null}
          {!isLastStep ? (
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await next();
                })
              }
            >
              Continue
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="danger"
              disabled={pending || !accessConfirmed}
              onClick={() =>
                start(async () => {
                  const saved = await saveCurrentStep(true);
                  if (!saved.ok) {
                    toast.error(saved.error);
                    return;
                  }
                  const check = await previewOffboardingCase(caseId, whatChanges?.plannedFingerprint);
                  if (!check.ok) {
                    toast.error(check.error);
                    return;
                  }
                  setWhatChanges(check.data!.whatChanges);
                  if (!whatChanges || check.data!.whatChangesStillValid === false) {
                    setDiverged(check.data!.whatChangesStillValid === false ? check.data!.whatChangesDiverged : undefined);
                    toast.error(
                      whatChanges
                        ? "What changes? drifted — review the updated preview, then confirm again."
                        : "Preview What changes? before executing offboarding.",
                    );
                    return;
                  }
                  const res = await executeOffboardingCase(caseId, check.data!.whatChanges.plannedFingerprint);
                  if (!res.ok) {
                    toast.error(res.error);
                    return;
                  }
                  if (res.data!.ended) {
                    toast.success(
                      `Employment ended. Withdrew ${res.data!.withdrawnAssignments} future shift(s). ${res.data!.payslipsRetained} payslip(s) retained.`,
                    );
                  } else {
                    toast.success(`Offboarding scheduled for ${endDate}. Employment stays active until then.`);
                  }
                  clearWhatChanges();
                  onOpenChange(false);
                  router.refresh();
                })
              }
            >
              {pending ? "Executing…" : endDate <= new Date().toISOString().slice(0, 10) ? "End employment now" : "Schedule offboarding"}
            </Button>
          )}
        </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Row-level / bulk entry: open wizard for the first selected person. */
export function OffboardingFromSelection({
  employeeId,
  employeeName,
  canOffboard,
}: {
  employeeId: string;
  employeeName: string;
  canOffboard: boolean;
}) {
  return <OffboardingWizardTrigger employeeId={employeeId} employeeName={employeeName} canOffboard={canOffboard} />;
}
