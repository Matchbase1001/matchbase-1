import "server-only";
import type {
  AiUsage,
  CandidateInvoice,
  CandidateSubscription,
  CareerGoal,
  CoverLetter,
  InterviewSession,
  JobAlertProfile,
  InterviewDailyUsage,
  JobSignal,
  MatchNote,
  ResumeCritique,
  ResumeDocument,
  SavedSearch,
  StripeEventRecord,
} from "@/lib/premium/types";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

function touch() {
  commit();
}

function demo() {
  const state = db();
  state.candidateSubscriptions ??= [];
  state.candidateInvoices ??= [];
  state.stripeEvents ??= [];
  state.premiumResumes ??= [];
  state.premiumCoverLetters ??= [];
  state.premiumInterviews ??= [];
  state.premiumCareerGoals ??= [];
  state.premiumSavedSearches ??= [];
  state.premiumAlertProfiles ??= [];
  state.premiumJobSignals ??= [];
  state.premiumAiUsage ??= [];
  state.premiumMatchNotes ??= [];
  state.premiumInterviewUsage ??= [];
  state.premiumResumeCritiques ??= [];
  return state;
}

export async function listSubscriptions(): Promise<CandidateSubscription[]> {
  if (dataMode() === "demo") return demo().candidateSubscriptions ?? [];
  const { data, error } = await serviceClient().from("candidate_subscriptions").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []).map(subscriptionFromRow);
}

export async function subscriptionForUser(userId: string): Promise<CandidateSubscription | undefined> {
  if (dataMode() === "demo") return demo().candidateSubscriptions?.find((row) => row.userId === userId);
  const { data, error } = await serviceClient().from("candidate_subscriptions").select("*").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? subscriptionFromRow(data) : undefined;
}

export async function saveSubscription(row: CandidateSubscription): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo().candidateSubscriptions!;
    const index = rows.findIndex((item) => item.userId === row.userId);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("candidate_subscriptions").upsert(subscriptionToRow(row));
  if (error) throw new Error(error.message);
}

export async function listInvoices(userId: string): Promise<CandidateInvoice[]> {
  if (dataMode() === "demo") return (demo().candidateInvoices ?? []).filter((row) => row.userId === userId);
  const { data, error } = await serviceClient().from("candidate_invoices").select("*").eq("user_id", userId);
  if (error) throw new Error(error.message);
  return (data ?? []).map(invoiceFromRow);
}

export async function saveInvoice(row: CandidateInvoice): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo().candidateInvoices!;
    const index = rows.findIndex((item) => item.id === row.id);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("candidate_invoices").upsert(invoiceToRow(row));
  if (error) throw new Error(error.message);
}

export async function stripeEventSeen(id: string): Promise<boolean> {
  if (dataMode() === "demo") return (demo().stripeEvents ?? []).some((row) => row.id === id);
  const { data, error } = await serviceClient().from("stripe_events").select("id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function rememberStripeEvent(row: StripeEventRecord): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo().stripeEvents!;
    if (!rows.some((item) => item.id === row.id)) rows.push(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("stripe_events").upsert({ id: row.id, type: row.type, processed_at: row.processedAt });
  if (error) throw new Error(error.message);
}

export async function listResumes(candidateId: string): Promise<ResumeDocument[]> {
  return listFor("premiumResumes", "premium_resume_documents", candidateId, resumeFromRow);
}

export async function resumeById(id: string, candidateId: string): Promise<ResumeDocument | undefined> {
  return (await listResumes(candidateId)).find((row) => row.id === id);
}

export async function saveResume(row: ResumeDocument): Promise<void> {
  await saveRow("premiumResumes", "premium_resume_documents", row, resumeToRow);
}

export async function listLetters(candidateId: string): Promise<CoverLetter[]> {
  return listFor("premiumCoverLetters", "premium_cover_letters", candidateId, letterFromRow);
}

export async function saveLetter(row: CoverLetter): Promise<void> {
  await saveRow("premiumCoverLetters", "premium_cover_letters", row, letterToRow);
}

export async function listInterviews(candidateId: string): Promise<InterviewSession[]> {
  return listFor("premiumInterviews", "premium_interview_sessions", candidateId, interviewFromRow);
}

export async function saveInterview(row: InterviewSession): Promise<void> {
  await saveRow("premiumInterviews", "premium_interview_sessions", row, interviewToRow);
}

export async function careerGoalFor(candidateId: string): Promise<CareerGoal | undefined> {
  return (await listFor("premiumCareerGoals", "premium_career_goals", candidateId, goalFromRow))[0];
}

export async function saveCareerGoal(row: CareerGoal): Promise<void> {
  await saveRow("premiumCareerGoals", "premium_career_goals", row, goalToRow);
}

export async function listSearches(candidateId: string): Promise<SavedSearch[]> {
  return listFor("premiumSavedSearches", "premium_saved_searches", candidateId, searchFromRow);
}

export async function saveSearch(row: SavedSearch): Promise<void> {
  await saveRow("premiumSavedSearches", "premium_saved_searches", row, searchToRow);
}

export async function listAlerts(candidateId: string): Promise<JobAlertProfile[]> {
  return listFor("premiumAlertProfiles", "premium_job_alert_profiles", candidateId, alertFromRow);
}

export async function saveAlert(row: JobAlertProfile): Promise<void> {
  await saveRow("premiumAlertProfiles", "premium_job_alert_profiles", row, alertToRow);
}

export async function listSignals(candidateId: string): Promise<JobSignal[]> {
  return listFor("premiumJobSignals", "premium_job_signals", candidateId, signalFromRow);
}

export async function saveSignal(row: JobSignal): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo().premiumJobSignals!;
    const index = rows.findIndex((item) => item.candidateId === row.candidateId && item.jobId === row.jobId);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("premium_job_signals").upsert(signalToRow(row));
  if (error) throw new Error(error.message);
}

export async function listAiUsage(candidateId: string): Promise<AiUsage[]> {
  return listFor("premiumAiUsage", "premium_ai_usage", candidateId, usageFromRow);
}

export async function saveAiUsage(row: AiUsage): Promise<void> {
  if (dataMode() === "demo") {
    demo().premiumAiUsage!.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("premium_ai_usage").insert(usageToRow(row));
  if (error) throw new Error(error.message);
}

export async function listMatchNotes(candidateId: string, jobId: string): Promise<MatchNote[]> {
  return (await listFor("premiumMatchNotes", "premium_match_notes", candidateId, noteFromRow)).filter((row) => row.jobId === jobId);
}

export async function saveMatchNote(row: MatchNote): Promise<void> {
  await saveRow("premiumMatchNotes", "premium_match_notes", row, noteToRow);
}

export async function listResumeCritiques(candidateId: string): Promise<ResumeCritique[]> {
  return listFor("premiumResumeCritiques", "premium_resume_critiques", candidateId, critiqueFromRow);
}

export async function saveResumeCritique(row: ResumeCritique): Promise<void> {
  await saveRow("premiumResumeCritiques", "premium_resume_critiques", row, critiqueToRow);
}

export async function interviewUsageForDay(candidateId: string, day: string): Promise<InterviewDailyUsage | undefined> {
  if (dataMode() === "demo") return demo().premiumInterviewUsage?.find((row) => row.candidateId === candidateId && row.day === day);
  const { data, error } = await serviceClient().from("premium_interview_daily_usage").select("*").eq("candidate_id", candidateId).eq("day", day).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? usageDayFromRow(data as Record<string, unknown>) : undefined;
}

export async function saveInterviewUsage(row: InterviewDailyUsage): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo().premiumInterviewUsage!;
    const index = rows.findIndex((item) => item.candidateId === row.candidateId && item.day === row.day);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from("premium_interview_daily_usage").upsert(usageDayToRow(row));
  if (error) throw new Error(error.message);
}

export async function listAllAlerts(): Promise<JobAlertProfile[]> {
  if (dataMode() === "demo") return demo().premiumAlertProfiles ?? [];
  const { data, error } = await serviceClient().from("premium_job_alert_profiles").select("*");
  if (error) throw new Error(error.message);
  return (data ?? []).map(alertFromRow);
}

type DemoKey =
  | "premiumResumes"
  | "premiumCoverLetters"
  | "premiumInterviews"
  | "premiumCareerGoals"
  | "premiumSavedSearches"
  | "premiumAlertProfiles"
  | "premiumJobSignals"
  | "premiumAiUsage"
  | "premiumMatchNotes"
  | "premiumResumeCritiques";

async function listFor<T extends { candidateId: string }>(demoKey: DemoKey, table: string, candidateId: string, map: (row: Record<string, unknown>) => T): Promise<T[]> {
  if (dataMode() === "demo") return ((demo()[demoKey] ?? []) as unknown as T[]).filter((row) => row.candidateId === candidateId);
  const { data, error } = await serviceClient().from(table).select("*").eq("candidate_id", candidateId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => map(row as Record<string, unknown>));
}

async function saveRow<T extends { id: string }>(demoKey: DemoKey, table: string, row: T, toRow: (row: T) => Record<string, unknown>): Promise<void> {
  if (dataMode() === "demo") {
    const rows = demo()[demoKey] as unknown as T[];
    const index = rows.findIndex((item) => item.id === row.id);
    if (index >= 0) rows[index] = row;
    else rows.unshift(row);
    touch();
    return;
  }
  const { error } = await serviceClient().from(table).upsert(toRow(row));
  if (error) throw new Error(error.message);
}

function subscriptionToRow(row: CandidateSubscription) {
  return {
    id: row.id,
    user_id: row.userId,
    candidate_id: row.candidateId,
    status: row.status,
    interval: row.interval,
    provider: row.provider,
    current_period_start: row.currentPeriodStart,
    current_period_end: row.currentPeriodEnd,
    cancel_at_period_end: row.cancelAtPeriodEnd,
    stripe_customer_id: row.stripeCustomerId ?? null,
    stripe_subscription_id: row.stripeSubscriptionId ?? null,
    sponsor_org_id: row.sponsorOrgId ?? null,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

function subscriptionFromRow(row: Record<string, unknown>): CandidateSubscription {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    candidateId: String(row.candidate_id),
    status: row.status as CandidateSubscription["status"],
    interval: row.interval as CandidateSubscription["interval"],
    provider: row.provider as CandidateSubscription["provider"],
    currentPeriodStart: String(row.current_period_start),
    currentPeriodEnd: String(row.current_period_end),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : undefined,
    stripeSubscriptionId: row.stripe_subscription_id ? String(row.stripe_subscription_id) : undefined,
    sponsorOrgId: row.sponsor_org_id ? String(row.sponsor_org_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function invoiceToRow(row: CandidateInvoice) {
  return {
    id: row.id,
    user_id: row.userId,
    subscription_id: row.subscriptionId,
    amount_cents: row.amountCents,
    currency: row.currency,
    status: row.status,
    period_label: row.periodLabel,
    stripe_invoice_id: row.stripeInvoiceId ?? null,
    issued_at: row.issuedAt,
  };
}

function invoiceFromRow(row: Record<string, unknown>): CandidateInvoice {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    subscriptionId: String(row.subscription_id),
    amountCents: Number(row.amount_cents),
    currency: "AUD",
    status: row.status as CandidateInvoice["status"],
    periodLabel: String(row.period_label),
    stripeInvoiceId: row.stripe_invoice_id ? String(row.stripe_invoice_id) : undefined,
    issuedAt: String(row.issued_at),
  };
}

function resumeToRow(row: ResumeDocument) {
  return { ...owned(row), name: row.name, template_id: row.templateId, kind: row.kind, job_id: row.jobId ?? null, summary: row.summary, sections: row.sections, customised: row.customised, source_profile_updated_at: row.sourceProfileUpdatedAt ?? null, created_at: row.createdAt, updated_at: row.updatedAt };
}
function resumeFromRow(row: Record<string, unknown>): ResumeDocument {
  return { ...ownedFrom(row), name: String(row.name), templateId: row.template_id as ResumeDocument["templateId"], kind: row.kind as ResumeDocument["kind"], jobId: row.job_id ? String(row.job_id) : undefined, summary: String(row.summary), sections: row.sections as ResumeDocument["sections"], customised: Boolean(row.customised), sourceProfileUpdatedAt: row.source_profile_updated_at ? String(row.source_profile_updated_at) : undefined, createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}
function letterToRow(row: CoverLetter) {
  return { ...owned(row), name: row.name, job_id: row.jobId ?? null, tone: row.tone, body: row.body, created_at: row.createdAt, updated_at: row.updatedAt };
}
function letterFromRow(row: Record<string, unknown>): CoverLetter {
  return { ...ownedFrom(row), name: String(row.name), jobId: row.job_id ? String(row.job_id) : undefined, tone: row.tone as CoverLetter["tone"], body: String(row.body), createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}
function interviewToRow(row: InterviewSession) {
  return { ...owned(row), job_id: row.jobId ?? null, title: row.title, turns: row.turns, questions: row.questions ?? null, status: row.status ?? "active", created_at: row.createdAt, updated_at: row.updatedAt };
}
function interviewFromRow(row: Record<string, unknown>): InterviewSession {
  return { ...ownedFrom(row), jobId: row.job_id ? String(row.job_id) : undefined, title: String(row.title), turns: row.turns as InterviewSession["turns"], questions: Array.isArray(row.questions) ? (row.questions as string[]) : undefined, status: row.status === "complete" ? "complete" : "active", createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}
function goalToRow(row: CareerGoal) {
  return { ...owned(row), target_title: row.targetTitle, notes: row.notes, updated_at: row.updatedAt };
}
function goalFromRow(row: Record<string, unknown>): CareerGoal {
  return { ...ownedFrom(row), targetTitle: String(row.target_title), notes: String(row.notes), updatedAt: String(row.updated_at) };
}
function searchToRow(row: SavedSearch) {
  return { ...owned(row), name: row.name, query: row.query, created_at: row.createdAt };
}
function searchFromRow(row: Record<string, unknown>): SavedSearch {
  return { ...ownedFrom(row), name: String(row.name), query: row.query as SavedSearch["query"], createdAt: String(row.created_at) };
}
function alertToRow(row: JobAlertProfile) {
  return { ...owned(row), name: row.name, paused: row.paused, frequency: row.frequency, prefs: row.prefs, notified_job_ids: row.notifiedJobIds, created_at: row.createdAt, updated_at: row.updatedAt };
}
function alertFromRow(row: Record<string, unknown>): JobAlertProfile {
  return { ...ownedFrom(row), name: String(row.name), paused: Boolean(row.paused), frequency: row.frequency as JobAlertProfile["frequency"], prefs: row.prefs as JobAlertProfile["prefs"], notifiedJobIds: (row.notified_job_ids as string[]) ?? [], createdAt: String(row.created_at), updatedAt: String(row.updated_at) };
}
function signalToRow(row: JobSignal) {
  return { id: row.id, candidate_id: row.candidateId, job_id: row.jobId, kind: row.kind, at: row.at };
}
function signalFromRow(row: Record<string, unknown>): JobSignal {
  return { id: String(row.id), candidateId: String(row.candidate_id), jobId: String(row.job_id), kind: row.kind as JobSignal["kind"], at: String(row.at) };
}
function usageToRow(row: AiUsage) {
  return { id: row.id, candidate_id: row.candidateId, user_id: row.userId, feature: row.feature, at: row.at };
}
function usageFromRow(row: Record<string, unknown>): AiUsage {
  return { id: String(row.id), candidateId: String(row.candidate_id), userId: String(row.user_id), feature: String(row.feature), at: String(row.at) };
}
function noteToRow(row: MatchNote) {
  return { id: row.id, candidate_id: row.candidateId, user_id: row.userId, job_id: row.jobId, category: row.category, note: row.note, created_at: row.createdAt };
}
function noteFromRow(row: Record<string, unknown>): MatchNote {
  return { id: String(row.id), candidateId: String(row.candidate_id), userId: String(row.user_id), jobId: String(row.job_id), category: String(row.category), note: String(row.note), createdAt: String(row.created_at) };
}
function critiqueToRow(row: ResumeCritique) {
  return { ...owned(row), job_id: row.jobId, resume_file_name: row.resumeFileName, body: row.body, created_at: row.createdAt };
}
function critiqueFromRow(row: Record<string, unknown>): ResumeCritique {
  return { ...ownedFrom(row), jobId: String(row.job_id), resumeFileName: String(row.resume_file_name), body: String(row.body), createdAt: String(row.created_at) };
}
function usageDayToRow(row: InterviewDailyUsage) {
  return { id: row.id, candidate_id: row.candidateId, user_id: row.userId, day: row.day, count: row.count, updated_at: row.updatedAt };
}
function usageDayFromRow(row: Record<string, unknown>): InterviewDailyUsage {
  return { id: String(row.id), candidateId: String(row.candidate_id), userId: String(row.user_id), day: String(row.day), count: Number(row.count), updatedAt: String(row.updated_at) };
}

function owned(row: { id: string; candidateId: string; userId: string }) {
  return { id: row.id, candidate_id: row.candidateId, user_id: row.userId };
}
function ownedFrom(row: Record<string, unknown>) {
  return { id: String(row.id), candidateId: String(row.candidate_id), userId: String(row.user_id) };
}
