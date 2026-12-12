import { z } from "zod";
import { abnFormatError, normaliseAbn } from "@/lib/abn/format";
import { workplaceIndustryById } from "@/lib/workforce/industry-awards";

/** Shared by the signup form and the server action so both reject the same input. */
export function confirmPasswordError(password: string, confirmPassword: string): string | undefined {
  if (confirmPassword.length === 0) return "Confirm your password";
  if (password !== confirmPassword) return "Passwords do not match";
  return undefined;
}

export function normalizeVerificationCode(raw: string): string {
  return raw.replace(/\s/g, "");
}

export function verificationCodeFormatError(code: string): string | undefined {
  if (!/^\d{6}$/.test(code)) return "Enter the 6-digit verification code";
  return undefined;
}

const accountFields = {
  accountType: z.enum(["employer", "candidate"]),
  name: z.string().trim().min(2, "Enter your full name").max(80),
  organisation: z.string().trim().max(80).optional(),
  abn: z.string().trim().max(20).optional(),
  tradingName: z.string().trim().max(80, "Keep the trading name under 80 characters").optional(),
  workplace: z.string().trim().max(120, "Keep the workplace under 120 characters").optional(),
  industry: z.string().trim().max(40).optional(),
  terms: z.literal("on", { error: "Please accept the terms to continue" }),
};

type EmployerFields = { accountType: "employer" | "candidate"; organisation?: string; abn?: string; tradingName?: string; workplace?: string; industry?: string };

function checkEmployerFields(v: EmployerFields, ctx: z.RefinementCtx) {
  if (v.accountType !== "employer") return;
  if (!v.organisation || v.organisation.length < 2) ctx.addIssue({ code: "custom", path: ["organisation"], message: "Enter your organisation name" });
  const message = abnFormatError(typeof v.abn === "string" ? v.abn : "");
  if (message) ctx.addIssue({ code: "custom", path: ["abn"], message });
  if (!workplaceIndustryById(v.industry)) ctx.addIssue({ code: "custom", path: ["industry"], message: "Choose the industry this workplace operates in" });
}

function normaliseEmployerFields<T extends EmployerFields>(v: T) {
  return v.accountType === "employer"
    ? { ...v, abn: normaliseAbn(v.abn ?? ""), tradingName: v.tradingName || undefined, workplace: v.workplace || undefined }
    : { ...v, abn: undefined, tradingName: undefined, workplace: undefined };
}

export const signupSchema = z
  .object({
    ...accountFields,
    email: z.email("Enter a valid email address").max(120),
    password: z.string().min(10, "Use at least 10 characters").max(200),
    confirmPassword: z.string().max(200),
  })
  .superRefine(
    (v, ctx) => {
      const message = confirmPasswordError(v.password, v.confirmPassword);
      if (message) ctx.addIssue({ code: "custom", path: ["confirmPassword"], message });
    },
    { when: () => true },
  )
  .superRefine(checkEmployerFields, { when: () => true })
  .transform(normaliseEmployerFields);

/** Finishing a Google/Apple signup: the email comes from the provider, and there's no password. */
export const oauthSignupSchema = z.object(accountFields).superRefine(checkEmployerFields, { when: () => true }).transform(normaliseEmployerFields);

export function readOAuthSignupFields(form: FormData) {
  return oauthSignupSchema.safeParse({
    accountType: form.get("accountType"),
    name: form.get("name"),
    organisation: form.get("organisation") || undefined,
    abn: form.get("abn") ?? undefined,
    tradingName: form.get("tradingName") || undefined,
    workplace: form.get("workplace") || undefined,
    industry: form.get("industry") || undefined,
    terms: form.get("terms"),
  });
}

export function toFieldErrors(error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (!key || fieldErrors[key]) continue;
    fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

export function readSignupFields(form: FormData) {
  return signupSchema.safeParse({
    accountType: form.get("accountType"),
    name: form.get("name"),
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    password: String(form.get("password") ?? ""),
    confirmPassword: String(form.get("confirmPassword") ?? ""),
    organisation: form.get("organisation") || undefined,
    abn: form.get("abn") ?? undefined,
    tradingName: form.get("tradingName") || undefined,
    workplace: form.get("workplace") || undefined,
    industry: form.get("industry") || undefined,
    terms: form.get("terms"),
  });
}

/** Employer "Verify ABN" only — no email, password, or terms required yet. */
export const abnVerifySchema = z
  .object({
    organisation: z.string().trim().max(80).optional(),
    abn: z.string().trim().max(20).optional(),
    tradingName: z.string().trim().max(80, "Keep the trading name under 80 characters").optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.organisation || v.organisation.length < 2) ctx.addIssue({ code: "custom", path: ["organisation"], message: "Enter your organisation name" });
    const message = abnFormatError(typeof v.abn === "string" ? v.abn : "");
    if (message) ctx.addIssue({ code: "custom", path: ["abn"], message });
  })
  .transform((v) => ({
    organisation: v.organisation!.trim(),
    abn: normaliseAbn(v.abn ?? ""),
    tradingName: v.tradingName || undefined,
  }));

export function readAbnVerifyFields(form: FormData) {
  return abnVerifySchema.safeParse({
    organisation: form.get("organisation") || undefined,
    abn: form.get("abn") ?? undefined,
    tradingName: form.get("tradingName") || undefined,
  });
}
