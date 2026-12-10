/** Australian TFN declaration helpers. Checksum and exemption codes are the published ATO rules. Withholding dollars stay on the synthetic rate until a reviewed tax table is connected. */

const WEIGHTS_9 = [1, 4, 3, 7, 5, 8, 6, 9, 10];
const WEIGHTS_8 = [10, 7, 8, 4, 6, 3, 5, 1];

/** Numbers the ATO uses as exemption codes, not as a person's TFN. */
const EXEMPTION_CODES = new Set(["000000000", "111111111", "333333333", "444444444"]);

export const TFN_EXEMPTIONS = [
  {
    id: "applied",
    label: "Application or enquiry is in progress",
    detail: "Ordinary withholding for 28 days from the start date. After that day, the no-TFN rate applies until the number is entered.",
    stpCode: "111111111",
  },
  {
    id: "under_18",
    label: "Under 18 and does not earn enough to pay tax",
    detail: "Ordinary withholding while this exemption applies. It ends if they earn enough to pay tax.",
    stpCode: "333333333",
  },
  {
    id: "pension",
    label: "Receives a pension, benefit or allowance",
    detail: "Ordinary resident withholding. Seniors and pensioners offset can apply on top of this.",
    stpCode: "444444444",
  },
  {
    id: "not_quoted",
    label: "Has not provided a TFN",
    detail: "No exemption applies. Withholding uses the no-TFN rate until a TFN or an exemption is recorded.",
    stpCode: "000000000",
  },
] as const;

export type TfnExemptionId = (typeof TFN_EXEMPTIONS)[number]["id"];
export type TaxResidency = "australian" | "foreign" | "working_holiday";
export type MedicareLevy = "standard" | "half" | "full";
export type StudyLoan = "help" | "vsl" | "fs" | "ssl" | "aasl";

export const STUDY_LOANS: { id: StudyLoan; label: string }[] = [
  { id: "help", label: "HELP" },
  { id: "vsl", label: "VET Student Loan" },
  { id: "fs", label: "Financial Supplement" },
  { id: "ssl", label: "Student Start-up Loan" },
  { id: "aasl", label: "Apprenticeship Support Loan" },
];

export function tfnDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 9);
}

export function isValidTfn(value: string): boolean {
  const digits = tfnDigits(value);
  if (EXEMPTION_CODES.has(digits) || /^(\d)\1+$/.test(digits)) return false;
  const weights = digits.length === 9 ? WEIGHTS_9 : digits.length === 8 ? WEIGHTS_8 : null;
  if (!weights) return false;
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * weights[index]!, 0);
  return sum % 11 === 0;
}

export function formatTfn(value: string): string {
  const digits = tfnDigits(value);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)} ${digits.slice(3)}`;
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function maskTfn(value: string): string {
  const digits = tfnDigits(value);
  if (digits.length < 3) return "";
  return `••• ••• ${digits.slice(-3)}`;
}

export type TaxDeclaration = {
  residency: TaxResidency;
  tfn?: string;
  exemption?: TfnExemptionId | "";
  claimsTaxFreeThreshold?: boolean;
  studyLoans?: StudyLoan[];
  medicareLevy?: MedicareLevy;
  startDate?: string;
  today?: string;
};

export type TaxScalePreview = {
  ready: boolean;
  id: string;
  label: string;
  summary: string;
  noTfnRate: boolean;
  graceUntil?: string;
  graceExpired?: boolean;
  stpCode?: string;
  threshold: boolean;
  studyLoan: boolean;
};

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function deriveTaxScale(input: TaxDeclaration): TaxScalePreview {
  const hasTfn = !!input.tfn && isValidTfn(input.tfn);
  const exemption = TFN_EXEMPTIONS.find((item) => item.id === input.exemption);
  const studyLoan = (input.studyLoans?.length ?? 0) > 0;
  const threshold = input.residency === "australian" && input.claimsTaxFreeThreshold === true;
  let graceUntil: string | undefined;
  let graceExpired = false;
  let noTfnRate = false;

  if (!hasTfn && input.exemption === "applied" && input.startDate) {
    graceUntil = addDays(input.startDate, 28);
    graceExpired = (input.today ?? new Date().toISOString().slice(0, 10)) > graceUntil;
    noTfnRate = graceExpired;
  } else if (!hasTfn && input.exemption === "not_quoted") {
    noTfnRate = true;
  } else if (!hasTfn && !input.exemption) {
    noTfnRate = false;
  }

  const ready = hasTfn || !!exemption;
  const medicare =
    input.medicareLevy === "half"
      ? " Medicare levy half exemption is recorded."
      : input.medicareLevy === "full"
        ? " Medicare levy full exemption is recorded."
        : "";
  const study = studyLoan ? " Study and training loan repayment is included." : "";

  if (!ready) {
    return {
      ready: false,
      id: "incomplete",
      label: "Tax scale not set",
      summary: "Enter a TFN, or choose why one cannot be provided.",
      noTfnRate: false,
      threshold,
      studyLoan,
    };
  }

  if (input.residency === "working_holiday") {
    return {
      ready: true,
      id: noTfnRate ? "whm_no_tfn" : "working_holiday",
      label: noTfnRate ? "Working holiday maker, no TFN" : "Working holiday maker",
      summary: noTfnRate
        ? "Working holiday maker with no usable TFN. A reviewed tax table withholds at the no-TFN rate."
        : `Working holiday maker scale from the first dollar. The tax-free threshold is not available.${study}`,
      noTfnRate,
      graceUntil,
      graceExpired,
      stpCode: hasTfn ? undefined : exemption?.stpCode,
      threshold: false,
      studyLoan,
    };
  }

  if (input.residency === "foreign") {
    return {
      ready: true,
      id: noTfnRate ? "foreign_no_tfn" : "foreign_resident",
      label: noTfnRate ? "Foreign resident, no TFN" : "Foreign resident",
      summary: `Foreign resident scale. The tax-free threshold is not available.${study}${medicare}`,
      noTfnRate,
      graceUntil,
      graceExpired,
      stpCode: hasTfn ? undefined : exemption?.stpCode,
      threshold: false,
      studyLoan,
    };
  }

  if (noTfnRate) {
    return {
      ready: true,
      id: "no_tfn",
      label: "No TFN quoted",
      summary: graceExpired
        ? "The 28-day grace has ended. Withholding uses the no-TFN rate until a TFN is entered."
        : "No TFN and no exemption. Withholding uses the no-TFN rate.",
      noTfnRate: true,
      graceUntil,
      graceExpired,
      stpCode: exemption?.stpCode,
      threshold: false,
      studyLoan,
    };
  }

  return {
    ready: true,
    id: threshold ? "resident_threshold" : "resident_no_threshold",
    label: threshold ? "Resident, tax-free threshold" : "Resident, no tax-free threshold",
    summary: `${threshold ? "Claims the tax-free threshold from this employer." : "Does not claim the tax-free threshold from this employer."}${study}${medicare}`,
    noTfnRate: false,
    graceUntil,
    graceExpired,
    stpCode: hasTfn ? undefined : exemption?.stpCode,
    threshold,
    studyLoan,
  };
}

export function taxWithholdingLabel(profile?: { taxScaleType?: string }): string {
  const scale = profile?.taxScaleType?.trim();
  if (!scale) return "Withholding (synthetic flat rate — set the tax scale on the employee)";
  return `Withholding — ${scale}. Dollar amount stays on the synthetic rate until a reviewed ATO tax table is connected.`;
}
