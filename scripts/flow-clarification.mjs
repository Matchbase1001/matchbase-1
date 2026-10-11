// Dev check: recruiter requests a clarification, the candidate answers it, and the match updates.
// Usage: node scripts/flow-clarification.mjs   (dev server on SMOKE_BASE, default http://localhost:3100)
import { createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

const base = process.env.SMOKE_BASE ?? "http://localhost:3100";
const secret = process.env.SESSION_SECRET ?? "matchflow-local-dev-session-secret-change-me";
const cookie = (uid) => {
  const body = Buffer.from(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
  return { name: "mf_session", value: `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`, url: base };
};

mkdirSync(".data/shots", { recursive: true });
const browser = await chromium.launch();
const errors = [];
async function as(uid) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.addCookies([cookie(uid)]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${uid}: ${e.message}`));
  return { ctx, page };
}

const review = `${base}/employer/candidates/app_sam_flagship`;

const maya = await as("usr_maya");
await maya.page.goto(review, { waitUntil: "networkidle" });
const request = maya.page.getByRole("button", { name: /Request clarification/ });
if (await request.count()) {
  await request.click();
  await maya.page.getByText(/^Sent \d question/).waitFor({ timeout: 15000 });
  console.log("maya: clarification requested");
} else {
  console.log("maya: nothing to request (already asked or already answered)");
}
await maya.page.screenshot({ path: ".data/shots/flow_1_requested.png", fullPage: true });

const sam = await as("usr_sam");
await sam.page.goto(`${base}/candidate/messages`, { waitUntil: "networkidle" });
await sam.page.screenshot({ path: ".data/shots/flow_2_candidate_messages.png", fullPage: true });
const cards = sam.page.locator("[data-clarification]");
const count = await cards.count();
console.log(`sam: ${count} pending question(s)`);
for (let i = 0; i < count; i++) {
  const card = cards.first();
  const label = await card.getAttribute("data-clarification");
  const time = card.locator('input[type="time"]');
  if (await time.count()) {
    await time.fill("20:00");
    await card.getByRole("button", { name: /Send answer/ }).click();
  } else if (await card.getByRole("button", { name: "Yes" }).count()) {
    await card.getByRole("button", { name: "Yes" }).click();
  } else {
    const input = card.locator("input, textarea").first();
    await input.fill("20:00");
    await card.getByRole("button", { name: /Send answer/ }).click();
  }
  await sam.page.waitForFunction((n) => document.querySelectorAll("[data-clarification]").length < n, count - i, { timeout: 15000 });
  console.log(`sam: answered ${label}`);
}
await sam.page.screenshot({ path: ".data/shots/flow_3_candidate_answered.png", fullPage: true });

await maya.page.goto(review, { waitUntil: "networkidle" });
await maya.page.screenshot({ path: ".data/shots/flow_4_updated_match.png", fullPage: true });
const summary = await maya.page.locator("main").innerText();
console.log(
  "maya: review page mentions:",
  ["Meets essentials", "Ready for review", "Answered", "candidate answer"].filter((s) => summary.toLowerCase().includes(s.toLowerCase())).join(", ") || "(none of the expected phrases)",
);

if (errors.length) console.log("Browser errors:\n" + [...new Set(errors)].join("\n"));
await browser.close();
