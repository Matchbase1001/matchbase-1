import type { Contract, Employee, PayrollProfile, PayrollReadinessSnapshot, RulePack } from "@/lib/domain/workforce";

/** Stable fingerprint of the inputs readiness depends on. Changing any invalidates handoffs/pending calcs. */
export function readinessFingerprint(employee: Employee, contract: Contract | undefined, profile: PayrollProfile | undefined, rule: RulePack | undefined): string {
  return [
    employee.id, employee.startDate, employee.endDate ?? "", employee.roleTitle, employee.employmentTypes.join(","), `rate:${employee.hourlyRateCents ?? "unset"}`, `v${employee.version}`,
    contract ? `${contract.id}:${contract.offerRevision}:${contract.status}:${contract.contentHash}` : "no-contract",
    profile ? `${profile.classification ?? ""}:${profile.payScheduleId ?? ""}:${profile.taxDeclarationStatus}:${profile.bankStatus}:${profile.superStatus}:v${profile.version}` : "no-profile",
    rule ? `${rule.id}:${rule.status}:${rule.effectiveFrom}:${rule.effectiveTo ?? ""}` : "no-rule",
  ].join("|");
}

export function computeReadiness(input: {
  employee: Employee;
  contract?: Contract;
  profile?: PayrollProfile;
  rule?: RulePack;
  onboardingReviewed: boolean;
  handoffFingerprint?: string;
  payDate: string;
}): PayrollReadinessSnapshot {
  const { employee, contract, profile, rule } = input;
  const blockers: PayrollReadinessSnapshot["blockers"] = [];
  const warnings: PayrollReadinessSnapshot["warnings"] = [];
  const add = (code: string, message: string, owner: string) => blockers.push({ code, message, owner });

  if (!contract || contract.status !== "signed") add("agreement", "Executed agreement is required before payroll readiness.", "Employer + employee");
  if (!employee.startDate) add("dates", "Employment start date is missing.", "Employer");
  if (!input.onboardingReviewed) add("onboarding", "Onboarding tasks have not all been reviewed.", "Onboarding reviewer");
  if (!profile) add("profile", "Payroll profile has not been started.", "Employee + payroll");
  else {
    if (profile.taxDeclarationStatus === "missing") add("tax", "Tax declaration status (or a legitimate alternative/exemption) is not recorded.", "Employee");
    if (profile.bankStatus === "missing") add("bank", "Bank/payment details status is not recorded.", "Employee");
    if (profile.superStatus === "missing") add("super", "Super choice/status is not recorded.", "Employee");
    if (!profile.classification) add("classification", "Payroll classification is not set.", "Payroll");
    if (!profile.payScheduleId) add("schedule", "Pay schedule is not set.", "Payroll");
    if (profile.bankStatus === "provided_synthetic" || profile.taxDeclarationStatus === "provided_synthetic" || profile.superStatus === "provided_synthetic")
      add("synthetic_data", "Payroll details are synthetic demo data and cannot support live payment.", "Payroll");
  }
  if (!rule) add("rules", "No effective-dated rule pack is selected.", "Payroll");
  else {
    if (rule.status !== "reviewed") add("rule_unreviewed", `Rule pack “${rule.id}” is ${rule.status} and not reviewed for live use.`, "Payroll reviewer");
    if (input.payDate < rule.effectiveFrom || (rule.effectiveTo && input.payDate > rule.effectiveTo)) add("rule_coverage", `Rule pack does not cover pay date ${input.payDate}.`, "Payroll");
  }
  const fingerprint = readinessFingerprint(employee, contract, profile, rule);
  const handoffAccepted = !!input.handoffFingerprint && input.handoffFingerprint === fingerprint;
  if (!handoffAccepted) add("handoff", "Native payroll handoff has not been accepted for the current inputs.", "Payroll");
  const payrollProfileComplete = !!profile && profile.taxDeclarationStatus !== "missing" && profile.bankStatus !== "missing" && profile.superStatus !== "missing" && !!profile.classification && !!profile.payScheduleId;
  return {
    employeeId: employee.id,
    fingerprint,
    onboardingComplete: input.onboardingReviewed,
    payrollProfileComplete,
    calculationsSupported: !!rule,
    complianceReviewed: rule?.status === "reviewed",
    handoffAccepted,
    payRunEligible: blockers.length === 0,
    blockers,
    warnings,
    computedAt: new Date().toISOString(),
  };
}
