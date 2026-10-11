// Dev helper: screenshots pages as a demo user. Usage: node scripts/shot.mjs <userId|-> [orgId] <path...>
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.SMOKE_BASE ?? "http://localhost:3100";
const secret = process.env.SESSION_SECRET ?? "matchflow-local-dev-session-secret-change-me";
const [userId, maybeOrg, ...rest] = process.argv.slice(2);
const orgId = maybeOrg?.startsWith("org_") ? maybeOrg : undefined;
const paths = orgId ? rest : [maybeOrg, ...rest].filter(Boolean);
const width = Number(process.env.SHOT_WIDTH ?? 1440);
const full = process.env.SHOT_FULL === "1";

mkdirSync(".data/shots", { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: process.env.SHOT_DARK === "1" ? "dark" : "light" });
if (userId && userId !== "-") {
  const body = Buffer.from(JSON.stringify({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  const token = `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
  await context.addCookies([{ name: "mf_session", value: token, url: base }]);
}
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
for (const p of paths) {
  await page.goto(base + p, { waitUntil: "networkidle" });
  // SHOT_CLICK="Button name|Other button" clicks buttons (by accessible name) in order before the screenshot.
  for (const name of (process.env.SHOT_CLICK ?? "").split("|").filter(Boolean)) {
    await page.locator("button, [role=radio], [role=tab]", { hasText: name }).first().click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
  }
  const file = `.data/shots/${p.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home"}${process.env.SHOT_SUFFIX ?? ""}.png`;
  await page.screenshot({ path: file, fullPage: full });
  console.log(`${file}`);
}
if (errors.length) console.log("Browser errors:\n" + [...new Set(errors)].join("\n"));
await browser.close();
