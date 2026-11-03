"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { OFFBOARDING_STEP_KEYS, type OffboardingStepKey } from "@/lib/domain/workforce";
import { OFFBOARDING_STEP_LABELS } from "@/lib/workforce/offboarding";
import { executeOffboardingCase, startOffboardingCase, updateOffboardingCase } from "@/server/actions/offboarding";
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

  const step = STEPS[stepIdx]!;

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
        className="sm:max-w-lg"
      >
        <ol className="mb-4 flex flex-wrap gap-1.5" aria-label="Offboarding steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                className={`rounded-md px-2 py-1 text-[11px] font-medium ${i === stepIdx ? "bg-primary text-primary-foreground" : i < stepIdx ? "bg-positive-bg text-positive-fg" : "bg-surface-subtle text-muted-foreground"}`}
                onClick={() => setStepIdx(i)}
              >
                {i + 1}. {OFFBOARDING_STEP_LABELS[s as OffboardingStepKey]}
              </button>
            </li>
          ))}
        </ol>

        <div className="space-y-3 text-sm">
          {step === "effectiveEndDate" ? (
            <Field label="Effective end date" htmlFor="off-end" required>
              <Input id="off-end" type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} />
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
              <Select id="off-shifts" value={disposition} onChange={(e) => setDisposition(e.target.value as typeof disposition)}>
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
              <label className="flex items-start gap-2">
                <Checkbox checked={accessConfirmed} onCheckedChange={(c) => setAccessConfirmed(c === true)} />
                <span>
                  <span className="font-medium">Confirm access revocation</span>
                  <span className="block text-xs text-muted-foreground">
                    Ending employment revokes workplace access and removes organisation membership unless you deliberately retain it as an authorised exception. Historical payslips stay available.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <Checkbox checked={retainMembership} onCheckedChange={(c) => setRetainMembership(c === true)} />
                <span>
                  <span className="font-medium">Retain organisation membership</span>
                  <span className="block text-xs text-muted-foreground">
                    Only for people who remain separately authorised (for example a hiring manager). Leave unchecked to revoke membership with employment.
                  </span>
                </span>
              </label>
            </div>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {stepIdx > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setStepIdx((i) => i - 1)}>
              Back
            </Button>
          ) : null}
          {stepIdx < STEPS.length - 1 ? (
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
                  const res = await executeOffboardingCase(caseId);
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
                  onOpenChange(false);
                  router.refresh();
                })
              }
            >
              {pending ? "Executing…" : endDate <= new Date().toISOString().slice(0, 10) ? "End employment now" : "Schedule offboarding"}
            </Button>
          )}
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
