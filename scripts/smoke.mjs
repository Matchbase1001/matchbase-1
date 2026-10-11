// Dev smoke test: requests pages as a given demo user using a locally signed session cookie.
// Usage: node scripts/smoke.mjs <userId> [orgId] <path...>
import { createHmac } from "node:crypto";

const base = process.env.SMOKE_BASE ?? "http://localhost:3100";
const secret = process.env.SESSION_SECRET ?? "matchflow-local-dev-session-secret-change-me";
const [userId, maybeOrg, ...rest] = process.argv.slice(2);
const orgId = maybeOrg?.startsWith("org_") ? maybeOrg : undefined;
const paths = orgId ? rest : [maybeOrg, ...rest].filter(Boolean);

const body = Buffer.from(JSON.stringify({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
const token = `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;

let failed = 0;
for (const p of paths) {
  const started = Date.now();
  const res = await fetch(base + p, { headers: { cookie: `mf_session=${token}` }, redirect: "manual" });
  const text = await res.text();
  const err = text.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
  const bad = res.status >= 500 || /Application error|Unhandled Runtime Error/.test(text);
  if (bad) failed++;
  console.log(`${res.status} ${String(Date.now() - started).padStart(5)}ms ${p} ${res.headers.get("location") ? "-> " + res.headers.get("location") : ""} ${err}`);
}
process.exit(failed ? 1 : 0);
