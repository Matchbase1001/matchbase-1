// Live smoke test of the mobile JSON API (/api/v1) against a running server in demo mode.
// Walks the clarification loop end to end: employer asks, candidate answers, compatibility updates.
// Usage: API_BASE=http://localhost:3200 node scripts/api-smoke.mjs
// Mutates demo data: run against a throwaway DEMO_DATA_DIR or reset afterwards (npm run demo:reset).
const base = (process.env.API_BASE ?? "http://localhost:3200").replace(/\/$/, "") + "/api/v1";
const APPLICATION_ID = process.env.SMOKE_APPLICATION ?? "app_sam_flagship";

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

function step(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) process.exit(1);
}

const personas = await call("GET", "/auth/demo-personas");
step("demo personas listed", personas.status === 200, personas.json?.personas?.map((p) => p.id).join(", "));

const owner = await call("POST", "/auth/demo-login", { body: { persona: "owner" } });
step("employer persona login", owner.status === 200, owner.json?.me?.activeOrg?.orgName);
const maya = owner.json.token;

const before = await call("GET", `/employer/applications/${APPLICATION_ID}`, { token: maya });
step("employer fetches application", before.status === 200, `essentials: ${before.json?.match?.essentialLabel}`);
const ask = before.json.missing.find((m) => !m.alreadyAsked);
step("application has an unanswered missing-information question", Boolean(ask), ask?.question ?? "none left: reset demo data (npm run demo:reset) or set SMOKE_APPLICATION");
const sent = await call("POST", `/employer/applications/${APPLICATION_ID}/clarifications`, { token: maya, body: { keys: [ask.key] } });
step("employer requests clarification", sent.status === 200, `sent ${sent.json?.sent}`);

const cand = await call("POST", "/auth/demo-login", { body: { persona: "candidate" } });
step("candidate persona login", cand.status === 200, cand.json?.me?.user?.name);
const sam = cand.json.token;

const list = await call("GET", "/candidate/clarifications", { token: sam });
const pending = list.json?.pending?.find((c) => c.status === "pending");
step("candidate lists clarifications", list.status === 200 && Boolean(pending), pending?.question);

const value = pending.answerType === "yes_no" ? true : pending.answerType === "choice" ? pending.options[0] : pending.answerType === "number" ? 5 : "Yes";
const answered = await call("POST", `/candidate/clarifications/${pending.id}/answer`, { token: sam, body: { value } });
step("candidate responds", answered.status === 200, answered.json?.message);

const after = await call("GET", `/employer/applications/${APPLICATION_ID}`, { token: maya });
const beforeCriterion = before.json.match.criteria.find((c) => c.status === "unknown");
const changed =
  after.json.match.essential !== before.json.match.essential ||
  after.json.match.preferenceScore !== before.json.match.preferenceScore ||
  after.json.match.criteria.filter((c) => c.status === "unknown").length < before.json.match.criteria.filter((c) => c.status === "unknown").length;
step(
  "employer sees compatibility recalculated",
  after.status === 200 && changed,
  `essentials ${before.json.match.essentialLabel} -> ${after.json.match.essentialLabel}; preference ${before.json.match.preferenceScore} -> ${after.json.match.preferenceScore}${beforeCriterion ? `; "${beforeCriterion.label}" now ${after.json.match.criteria.find((c) => c.requirementId === beforeCriterion.requirementId)?.statusLabel}` : ""}`,
);

const notes = await call("GET", "/notifications", { token: maya });
step(
  "employer has in-app notification",
  notes.json?.items?.some((n) => n.kind === "clarification_answered"),
  notes.json?.channelNote,
);

for (const t of [maya, sam]) await call("POST", "/auth/logout", { token: t });
const revoked = await call("GET", "/me", { token: sam });
step("logged-out token rejected", revoked.status === 401);
console.log("\nAPI smoke test passed.");
