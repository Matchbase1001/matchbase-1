import "server-only";
import type { Candidate, Organisation, User, Workplace } from "@/lib/domain/types";
import type { Employee, OnboardingTask, PayrollProfile, WorkspaceInvite } from "@/lib/domain/workforce";
import { env, integrations } from "@/config/env";
import { dataMode } from "@/server/db/mode";
import type { Credential, DemoState } from "./state";

const BUCKET = "preview-demo-overlay";
const OBJECT = "overlay.json";

export interface PreviewDemoOverlay {
  workplacesByOrg: Record<string, Workplace[]>;
  workspaceInvites: WorkspaceInvite[];
  users: User[];
  credentials: Credential[];
  candidates: Candidate[];
  organisations: Organisation[];
  employees: Employee[];
  onboardingTasks: OnboardingTask[];
  payrollProfiles: PayrollProfile[];
}

const g = globalThis as unknown as { __matchbasePreviewOverlay?: PreviewDemoOverlay | null; __matchbasePreviewOverlayLoaded?: boolean };

export function previewDemoPersistenceEnabled() {
  return process.env.VERCEL_ENV === "preview" && dataMode() === "demo" && integrations.supabase && Boolean(env.SUPABASE_SERVICE_ROLE_KEY);
}

function upsertById<T extends { id: string }>(current: T[] | undefined, incoming: T[]): T[] {
  const map = new Map((current ?? []).map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()];
}

function upsertCredentials(current: Credential[] | undefined, incoming: Credential[]): Credential[] {
  const map = new Map((current ?? []).map((item) => [item.userId, item]));
  for (const item of incoming) map.set(item.userId, item);
  return [...map.values()];
}

export function overlayFromState(state: DemoState): PreviewDemoOverlay {
  const workplacesByOrg: Record<string, Workplace[]> = {};
  for (const org of state.organisations) workplacesByOrg[org.id] = [...(org.workplaces ?? [])];
  const extraUsers = state.users.filter((user) => !user.isDemo);
  const extraUserIds = new Set(extraUsers.map((user) => user.id));
  return {
    workplacesByOrg,
    workspaceInvites: [...(state.workspaceInvites ?? [])],
    users: extraUsers,
    credentials: state.credentials.filter((item) => extraUserIds.has(item.userId)),
    candidates: state.candidates.filter((candidate) => candidate.userId && extraUserIds.has(candidate.userId)),
    organisations: state.organisations.filter((org) => !org.isDemo),
    employees: [...(state.employees ?? [])],
    onboardingTasks: [...(state.onboardingTasks ?? [])],
    payrollProfiles: [...(state.payrollProfiles ?? [])],
  };
}

export function mergePreviewDemoOverlay(state: DemoState, overlay: PreviewDemoOverlay | null | undefined) {
  if (!overlay) return state;
  state.organisations = upsertById(state.organisations, overlay.organisations ?? []);
  for (const org of state.organisations) {
    const workplaces = overlay.workplacesByOrg[org.id];
    if (workplaces) org.workplaces = workplaces.map((item) => ({ ...item }));
  }
  state.users = upsertById(state.users, overlay.users);
  const credentialIds = new Set(overlay.credentials.map((item) => item.userId));
  state.credentials = [...state.credentials.filter((item) => !credentialIds.has(item.userId)), ...overlay.credentials];
  state.candidates = upsertById(state.candidates, overlay.candidates);
  state.employees = upsertById(state.employees, overlay.employees);
  state.onboardingTasks = upsertById(state.onboardingTasks, overlay.onboardingTasks);
  state.payrollProfiles = upsertById(state.payrollProfiles, overlay.payrollProfiles);
  state.workspaceInvites = upsertById(state.workspaceInvites, overlay.workspaceInvites);
  return state;
}

export function cachedPreviewDemoOverlay() {
  return g.__matchbasePreviewOverlay ?? null;
}

async function storageClient() {
  const { serviceClient } = await import("@/server/supabase/clients");
  return serviceClient();
}

async function ensureBucket() {
  const sb = await storageClient();
  const { data } = await sb.storage.getBucket(BUCKET);
  if (data) return sb;
  const { error } = await sb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: 8_000_000 });
  if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  return sb;
}

export async function ensurePreviewDemoOverlay(): Promise<void> {
  if (!previewDemoPersistenceEnabled()) return;
  try {
    const sb = await ensureBucket();
    const { data, error } = await sb.storage.from(BUCKET).download(OBJECT);
    if (error || !data) {
      g.__matchbasePreviewOverlay ??= {
        workplacesByOrg: {},
        workspaceInvites: [],
        users: [],
        credentials: [],
        candidates: [],
        organisations: [],
        employees: [],
        onboardingTasks: [],
        payrollProfiles: [],
      };
      g.__matchbasePreviewOverlayLoaded = true;
      return;
    }
    g.__matchbasePreviewOverlay = JSON.parse(await data.text()) as PreviewDemoOverlay;
    g.__matchbasePreviewOverlayLoaded = true;
  } catch (err) {
    console.error("[preview-demo] Could not load shared demo overlay.", err);
  }
}

function mergeOverlayForPersist(next: PreviewDemoOverlay, previous: PreviewDemoOverlay | null | undefined): PreviewDemoOverlay {
  if (!previous) return next;
  const workplacesByOrg = { ...previous.workplacesByOrg, ...next.workplacesByOrg };
  for (const [orgId, workplaces] of Object.entries(previous.workplacesByOrg)) {
    if (!(next.workplacesByOrg[orgId]?.length) && workplaces.length) workplacesByOrg[orgId] = workplaces;
  }
  return {
    workplacesByOrg,
    workspaceInvites: upsertById(previous.workspaceInvites, next.workspaceInvites),
    users: upsertById(previous.users, next.users),
    credentials: upsertCredentials(previous.credentials, next.credentials),
    candidates: upsertById(previous.candidates, next.candidates),
    organisations: upsertById(previous.organisations, next.organisations),
    employees: upsertById(previous.employees, next.employees),
    onboardingTasks: upsertById(previous.onboardingTasks, next.onboardingTasks),
    payrollProfiles: upsertById(previous.payrollProfiles, next.payrollProfiles),
  };
}

export async function persistPreviewDemoOverlay(state: DemoState): Promise<void> {
  if (!previewDemoPersistenceEnabled()) return;
  await ensurePreviewDemoOverlay();
  if (!g.__matchbasePreviewOverlayLoaded) {
    throw new Error("Shared preview demo overlay is not loaded.");
  }
  const overlay = mergeOverlayForPersist(overlayFromState(state), g.__matchbasePreviewOverlay);
  g.__matchbasePreviewOverlay = overlay;
  try {
    const sb = await ensureBucket();
    const body = JSON.stringify(overlay);
    const { error } = await sb.storage.from(BUCKET).upload(OBJECT, body, {
      upsert: true,
      contentType: "application/json",
    });
    if (error) throw error;
  } catch (err) {
    console.error("[preview-demo] Could not save shared demo overlay.", err);
    throw err;
  }
}
