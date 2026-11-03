import { describe, expect, it } from "vitest";
import {
  applyPayrollOrgSettings,
  defaultPayrollOrgSettings,
  GL_ACCOUNT_OPTIONS,
  resolvePayrollOrgSettings,
  validatePayrollOrgSettingsPatch,
} from "@/lib/payroll/settings-defaults";
import {
  DemoSyntheticProvider,
  getActivePayrollProvider,
  payrollConnectionSummary,
  wageMoneyStatusLabel,
} from "@/lib/payroll/provider";
import { payRunStatusLabel } from "@/lib/payroll/display";

describe("payroll org settings persistence helpers", () => {
  it("resolves defaults when nothing is saved", () => {
    const resolved = resolvePayrollOrgSettings(undefined);
    expect(resolved.bankAccount).toBe(GL_ACCOUNT_OPTIONS.bank[0]);
    expect(resolved.showAnnualSalary).toBe(true);
    expect(resolved.helpBannerHidden).toBe(false);
    expect(resolved.history).toEqual([]);
  });

  it("rejects invalid GL account values", () => {
    const bad = validatePayrollOrgSettingsPatch({ bankAccount: "Not a real account" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/bankAccount/i);
  });

  it("persists a patch into the next settings object with history", () => {
    const current = defaultPayrollOrgSettings();
    const nextAccount = GL_ACCOUNT_OPTIONS.bank[1]!;
    const { settings, changedKeys } = applyPayrollOrgSettings({
      current,
      patch: {
        bankAccount: nextAccount,
        showEmploymentBasis: true,
      },
      at: "2026-11-03T01:00:00.000Z",
      byUserId: "usr_test",
      byName: "Test User",
    });

    expect(changedKeys).toEqual(["bankAccount", "showEmploymentBasis"]);
    expect(settings.bankAccount).toBe(nextAccount);
    expect(settings.showEmploymentBasis).toBe(true);
    expect(settings.updatedAt).toBe("2026-11-03T01:00:00.000Z");
    expect(settings.history[0]).toMatchObject({
      byUserId: "usr_test",
      byName: "Test User",
      detail: "bankAccount, showEmploymentBasis",
    });
    // Prior object is not mutated.
    expect(current.bankAccount).toBe(GL_ACCOUNT_OPTIONS.bank[0]);
    expect(current.history).toHaveLength(0);
  });

  it("no-ops when the patch matches current values", () => {
    const current = defaultPayrollOrgSettings();
    const { settings, changedKeys } = applyPayrollOrgSettings({
      current,
      patch: { bankAccount: current.bankAccount, showAnnualSalary: current.showAnnualSalary },
      at: "2026-11-03T01:00:00.000Z",
      byUserId: "usr_test",
      byName: "Test User",
    });
    expect(changedKeys).toEqual([]);
    expect(settings.history).toHaveLength(0);
  });

  it("persists help banner hide as a real settings flag", () => {
    const { settings, changedKeys } = applyPayrollOrgSettings({
      current: undefined,
      patch: { helpBannerHidden: true },
      at: "2026-11-03T02:00:00.000Z",
      byUserId: "usr_test",
      byName: "Test User",
    });
    expect(changedKeys).toEqual(["helpBannerHidden"]);
    expect(settings.helpBannerHidden).toBe(true);
  });
});

describe("demo payroll provider honesty", () => {
  it("active provider is the demo synthetic adapter", () => {
    const provider = getActivePayrollProvider();
    expect(provider.info.id).toBe(DemoSyntheticProvider.info.id);
    expect(provider.info.status).toBe("demo");
    expect(provider.info.supportsStp).toBe(false);
    expect(provider.info.supportsLiveAbaPayment).toBe(false);
    expect(provider.canMarkPaid(true)).toBe(false);
  });

  it("connection summary never claims live STP or bank payment", () => {
    const summary = payrollConnectionSummary();
    expect(summary.status).toBe("demo");
    expect(summary.supportsStp).toBe(false);
    expect(summary.supportsLiveAbaPayment).toBe(false);
    expect(summary.detail.toLowerCase()).toMatch(/blocked|not paid|synthetic/);
  });

  it("money labels never imply bank payment succeeded", () => {
    expect(DemoSyntheticProvider.moneyLabel("payslip_finalised").toLowerCase()).toContain("not paid");
    expect(DemoSyntheticProvider.moneyLabel("paid").toLowerCase()).not.toBe("paid");
    expect(wageMoneyStatusLabel("paid", { hasPaymentConfirmation: true }).toLowerCase()).toContain("not paid");
  });

  it("finalised pay-run status stays distinct from paid", () => {
    expect(payRunStatusLabel("finalised").toLowerCase()).toContain("not paid");
    expect(payRunStatusLabel("finalised").toLowerCase()).not.toBe("paid");
  });
});
