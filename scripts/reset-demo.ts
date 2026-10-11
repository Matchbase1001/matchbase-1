/**
 * Restores the seeded demo data on disk.
 *
 * Usage: npm run demo:reset
 *
 * A running dev server keeps its own in-memory copy and will overwrite this
 * file on its next change. Either stop the server first, or use
 * Settings → Reset demo data in the app (owner of a demo organisation).
 */
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { seedDemoState } from "../src/server/demo/seed";

const dir = process.env.DEMO_DATA_DIR ?? path.join(process.cwd(), ".data");
const file = path.join(dir, "demo-state.json");

const started = Date.now();
const state = seedDemoState();
mkdirSync(dir, { recursive: true });
writeFileSync(`${file}.tmp`, JSON.stringify(state));
renameSync(`${file}.tmp`, file);
rmSync(path.join(dir, "uploads"), { recursive: true, force: true });

console.log(
  `Demo data reset: ${state.organisations.length} organisations, ${state.jobs.length} jobs, ${state.candidates.length} candidates, ${state.applications.length} applications (${Date.now() - started} ms).`,
);
console.log(`Written to ${file}. Restart the dev server if it is running.`);
