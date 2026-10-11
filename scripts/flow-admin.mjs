// Dev check: team invite + join, simulated plan change with feature gating, settings save, demo reset.
// Usage: node scripts/flow-admin.mjs   (dev server on SMOKE_BASE, default http://localhost:3100)
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.SMOKE_BASE ?? "http://localhost:3100";
const secret = process.env.SESSION_SECRET ?? "matchbase-local-dev-session-secret-change-me";
const cookie = (uid) => {
  const body = Buffer.from(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  return { name: "mf_session", value: `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`, url: base };
};

mkdirSync(".data/shots", { recursive: true });
const browser = await chromium.launch();
const errors = [];
async function as(uid) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  if (uid) await ctx.addCookies([cookie(uid)]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${uid ?? "anon"}: ${e.message}`));
  return { ctx, page };
}
const check = (label, ok) => console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);

const maya = await as("usr_maya");
const p = maya.page;

// Team invite -> join with a new account
const email = `flow.${Date.now()}@northwind.demo`;
await p.goto(`${base}/employer/team`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Invite member" }).click();
await p.locator("#tm-email").fill(email);
await p.locator("#tm-role").selectOption("hiring_manager");
await p.getByRole("dialog").locator('button[role="checkbox"]').first().click();
await p.getByRole("button", { name: "Create invitation" }).click();
const link = await p.locator("code").filter({ hasText: "/join/" }).innerText();
check("invite link created", link.includes("/join/"));
const joinPath = link.slice(link.indexOf("/join/"));

const guest = await as(null);
await guest.page.goto(base + joinPath, { waitUntil: "networkidle" });
await guest.page.screenshot({ path: ".data/shots/flow_join.png", fullPage: true });
await guest.page.locator("#join-name").fill("Flow Tester");
await guest.page.locator("#join-password").fill("correct-horse-battery");
await guest.page.getByRole("button", { name: "Create account and join" }).click();
await guest.page.waitForURL(/\/employer\/dashboard/, { timeout: 15000 });
check("new member lands on employer dashboard", true);
await guest.page.goto(`${base}/employer/jobs`, { waitUntil: "networkidle" });
const jobsText = await guest.page.locator("main").innerText();
check("hiring manager sees only the assigned job", !jobsText.includes("Senior Frontend Engineer"));

// Simulated downgrade -> simulator gated -> upgrade back
await p.goto(`${base}/employer/billing`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Switch to Growth" }).click();
await p.getByRole("alertdialog").screenshot({ path: ".data/shots/flow_downgrade_dialog.png" });
await p.getByRole("button", { name: "Apply simulated change" }).click();
await p.getByText("Switched to Growth").waitFor({ timeout: 15000 });
await p.goto(`${base}/employer/simulator`, { waitUntil: "networkidle" });
const gated = await p.locator("main").innerText();
check("simulator gated on Growth", /not included in the Growth plan/i.test(gated));
await p.screenshot({ path: ".data/shots/flow_gated_simulator.png" });
await p.goto(`${base}/employer/billing`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Upgrade to Business" }).click();
await p.getByRole("button", { name: "Apply simulated change" }).click();
await p.getByText("Switched to Business").waitFor({ timeout: 15000 });
await p.goto(`${base}/employer/simulator`, { waitUntil: "networkidle" });
check("simulator available again on Business", !/not included in the/i.test(await p.locator("main").innerText()));

// Settings save
await p.goto(`${base}/employer/settings`, { waitUntil: "networkidle" });
await p.locator("#org-days").fill("6");
await p.getByRole("button", { name: "Save settings" }).click();
await p.getByText("Settings saved").waitFor({ timeout: 15000 });
await p.reload({ waitUntil: "networkidle" });
check("response window persisted", (await p.locator("#org-days").inputValue()) === "6");

// Reset demo
await p.getByRole("button", { name: "Reset demo data" }).click();
await p.getByRole("button", { name: "Reset demo" }).click();
await p.waitForURL(/\/employer\/dashboard/, { timeout: 15000 });
await p.goto(`${base}/employer/settings`, { waitUntil: "networkidle" });
check("reset restored response window", (await p.locator("#org-days").inputValue()) === "4");
await p.goto(`${base}/employer/team`, { waitUntil: "networkidle" });
check("reset removed the joined member", !(await p.locator("main").innerText()).includes("Flow Tester"));

if (errors.length) console.log("Browser errors:\n" + [...new Set(errors)].join("\n"));
await browser.close();
