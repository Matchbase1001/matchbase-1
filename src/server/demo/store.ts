import "server-only";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { env } from "@/config/env";
import { ensureAccessModel } from "./access-backfill";
import { ensureJobEmploymentTypes, needsJobEmploymentTypes } from "./job-backfill";
import { ensureOrgVerification, needsOrgVerification } from "./org-backfill";
import { consolidateDuplicateEmployees } from "./employee-dedupe";
import { ensureWorkforce, needsWorkforce } from "./workforce-backfill";
import { DEMO_MEMBER_PROFILES, seedDemoState } from "./seed";
import { DEMO_STATE_VERSION, type DemoState } from "./state";

/**
 * In-memory demo database persisted to a local JSON file.
 *
 * This adapter exists so the product is fully usable without external
 * services. It is single-process only: on serverless platforms each instance
 * holds its own copy. Production deployments use the Supabase adapter and the
 * migrations in supabase/migrations.
 */

interface Holder {
  state: DemoState | null;
  writeTimer: ReturnType<typeof setTimeout> | null;
  revision: number;
  generation: number;
  jobEpochs: Map<string, number>;
}

const g = globalThis as unknown as { __matchbaseDemo?: Holder };
const holder: Holder = (g.__matchbaseDemo ??= { state: null, writeTimer: null, revision: 0, generation: 0, jobEpochs: new Map() });
holder.generation ??= 0;

function dataFile() {
  const dir = env.DEMO_DATA_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");
  return { dir, file: path.join(/*turbopackIgnore: true*/ dir, "demo-state.json") };
}

function load(): DemoState {
  const { file } = dataFile();
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as DemoState;
      if (parsed.version === DEMO_STATE_VERSION) {
        return ensureWorkforce(ensureJobEmploymentTypes(ensureOrgVerification(ensureAccessModel(parsed, DEMO_MEMBER_PROFILES))));
      }
      console.warn(`[demo-store] Demo data version ${parsed.version} is outdated; reseeding.`);
    } catch (err) {
      console.error("[demo-store] Could not read demo data; reseeding.", err);
    }
  }
  const seeded = seedDemoState();
  writeNow(seeded);
  return seeded;
}

function writeNow(state: DemoState) {
  if (env.NODE_ENV === "test") return;
  const { dir, file } = dataFile();
  try {
    mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(state));
    renameSync(tmp, file);
  } catch (err) {
    // Persistence is best-effort in demo mode; the in-memory state stays authoritative.
    console.error("[demo-store] Failed to persist demo data.", err);
  }
}

export function db(): DemoState {
  if (!holder.state) {
    holder.state = load();
    // Persist backfill + People-card dedupe applied during load.
    commit();
  } else {
    if (!holder.state.permissionSets) ensureAccessModel(holder.state, DEMO_MEMBER_PROFILES);
    if (needsOrgVerification(holder.state.organisations)) ensureOrgVerification(holder.state);
    if (needsJobEmploymentTypes(holder.state.jobs)) {
      ensureJobEmploymentTypes(holder.state);
      commit();
    }
    if (needsWorkforce(holder.state)) {
      ensureWorkforce(holder.state);
      commit();
    }
    // Heal duplicate People cards left over from older invite/manual-add paths.
    if (consolidateDuplicateEmployees(holder.state)) commit();
  }
  return holder.state;
}

/** Call after every mutation. Persists asynchronously (debounced). */
export function commit(changedJobIds: string[] = []) {
  holder.revision++;
  for (const jobId of changedJobIds) holder.jobEpochs.set(jobId, (holder.jobEpochs.get(jobId) ?? 0) + 1);
  if (holder.writeTimer) clearTimeout(holder.writeTimer);
  holder.writeTimer = setTimeout(() => {
    holder.writeTimer = null;
    if (holder.state) writeNow(holder.state);
  }, 400);
}

/** Epochs never repeat across resets, so cached match results from a previous dataset can't be served. */
export function jobEpoch(jobId: string): number {
  return holder.generation * 1_000_000 + (holder.jobEpochs.get(jobId) ?? 0);
}

export function resetDemoState(): DemoState {
  if (holder.writeTimer) clearTimeout(holder.writeTimer);
  holder.writeTimer = null;
  holder.state = seedDemoState();
  holder.jobEpochs.clear();
  holder.generation++;
  holder.revision++;
  writeNow(holder.state);
  return holder.state;
}

/** Test helper: replace state in memory without touching disk. */
export function __setStateForTests(state: DemoState) {
  holder.state = state;
  holder.jobEpochs.clear();
  holder.generation++;
}
