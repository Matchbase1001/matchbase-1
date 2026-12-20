/**
 * Payroll provider seam. Runtime uses the demo synthetic adapter until a real
 * provider is connected. UI must never label amounts as "paid" without a
 * confirmed payment record from the active provider.
 */

export type PayrollProviderConnectionStatus = "not_connected" | "demo" | "connected";

export type PayrollMoneyPhase =
  | "estimated"
  | "approved_timesheets"
  | "pay_run_prepared"
  | "payslip_finalised"
  | "paid";

export interface PayrollProviderInfo {
  id: string;
  label: string;
  region: "AU";
  status: PayrollProviderConnectionStatus;
  /** Honest capability flags for the UI. */
  supportsStp: boolean;
  supportsLiveAbaPayment: boolean;
  supportsPaymentConfirmation: boolean;
}

export interface PayrollProvider {
  info: PayrollProviderInfo;
  /** Label for a money amount at a given lifecycle phase. */
  moneyLabel(phase: PayrollMoneyPhase): string;
  /** Whether the UI may show "Paid". */
  canMarkPaid(hasPaymentConfirmation: boolean): boolean;
}

export const DemoSyntheticProvider: PayrollProvider = {
  info: {
    id: "demo_synthetic_au",
    label: "Matchbase demo (AU synthetic)",
    region: "AU",
    status: "demo",
    supportsStp: false,
    supportsLiveAbaPayment: false,
    supportsPaymentConfirmation: false,
  },
  moneyLabel(phase) {
    switch (phase) {
      case "estimated":
        return "Estimated (synthetic)";
      case "approved_timesheets":
        return "Approved hours";
      case "pay_run_prepared":
        return "Prepared (not paid)";
      case "payslip_finalised":
        return "Payslip issued (not paid)";
      case "paid":
        // Demo provider never confirms bank movement — callers must gate on canMarkPaid.
        return "Payment not confirmed (demo)";
    }
  },
  canMarkPaid(_hasPaymentConfirmation) {
    // Demo synthetic adapter never treats amounts as bank-paid.
    void _hasPaymentConfirmation;
    return false;
  },
};

/** Placeholder for a future live AU provider (e.g. Xero). Not wired. */
export const UnconnectedLiveProvider: PayrollProvider = {
  info: {
    id: "live_au_unconnected",
    label: "Connect a payroll provider",
    region: "AU",
    status: "not_connected",
    supportsStp: true,
    supportsLiveAbaPayment: true,
    supportsPaymentConfirmation: true,
  },
  moneyLabel(phase) {
    return DemoSyntheticProvider.moneyLabel(phase);
  },
  canMarkPaid(hasPaymentConfirmation) {
    return hasPaymentConfirmation === true;
  },
};

/** Active runtime provider for this demo deployment. */
export function getActivePayrollProvider(): PayrollProvider {
  return DemoSyntheticProvider;
}

export function payrollConnectionSummary(provider: PayrollProvider = getActivePayrollProvider()): {
  status: PayrollProviderConnectionStatus;
  headline: string;
  detail: string;
  supportsStp: boolean;
  supportsLiveAbaPayment: boolean;
} {
  const { info } = provider;
  if (info.status === "demo") {
    return {
      status: "demo",
      headline: "Sandbox payroll provider",
      detail:
        "Synthetic AU rates and status-only tax/bank/super. STP lodging and live bank payment are blocked until a real provider is connected. Finalising issues payslips only — it does not mark wages paid.",
      supportsStp: info.supportsStp,
      supportsLiveAbaPayment: info.supportsLiveAbaPayment,
    };
  }
  if (info.status === "connected") {
    return {
      status: "connected",
      headline: `${info.label} connected`,
      detail: "Live payroll actions use the connected provider.",
      supportsStp: info.supportsStp,
      supportsLiveAbaPayment: info.supportsLiveAbaPayment,
    };
  }
  return {
    status: "not_connected",
    headline: "No live payroll provider",
    detail: "Connect an AU payroll provider to enable STP and payment confirmation. Demo calculations remain available.",
    supportsStp: info.supportsStp,
    supportsLiveAbaPayment: info.supportsLiveAbaPayment,
  };
}

/** Honest wage-money label for UI. Never returns bare "Paid" without confirmation. */
export function wageMoneyStatusLabel(
  phase: PayrollMoneyPhase,
  opts: { hasPaymentConfirmation?: boolean; provider?: PayrollProvider } = {},
): string {
  const provider = opts.provider ?? getActivePayrollProvider();
  if (phase === "paid") {
    if (!provider.canMarkPaid(opts.hasPaymentConfirmation === true)) {
      return provider.moneyLabel("payslip_finalised");
    }
    return provider.moneyLabel("paid");
  }
  return provider.moneyLabel(phase);
}
