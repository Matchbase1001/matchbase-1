import { expect, type Browser, type Page } from "@playwright/test";

export type Persona = "Maya Chen" | "Daniel Okafor" | "Priya Raman" | "Andy Kang" | "Jonah Kim" | "Alex Morgan";

/** Seeded personal passcodes for demo employer accounts. */
export const DEMO_PASSCODES = { "Maya Chen": "1234", "Daniel Okafor": "2345", "Priya Raman": "3456", "Andy Kang": "4567" } as const;

/** Signs in through the demo persona picker, in a fresh browser context: Sam on the job seeker site, everyone else on the employer site. */
export async function signInAs(browser: Browser, persona: Persona): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(persona === "Jonah Kim" ? "/login" : "/employers/login");
  await page.getByRole("button", { name: new RegExp(persona) }).click();
  await page.waitForURL((url) => !url.pathname.endsWith("/login"));
  return page;
}

/** Enters a personal passcode on a protected page (billing, team or settings) and waits for it to open. */
export async function unlock(page: Page, passcode: string) {
  await page.getByLabel("Personal passcode").fill(passcode);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("button", { name: "Lock now" })).toBeVisible();
}

/** Restores seeded demo data via Settings (owner of a demo organisation). */
export async function resetDemo(browser: Browser) {
  const page = await signInAs(browser, "Maya Chen");
  await page.goto("/employer/settings");
  await unlock(page, DEMO_PASSCODES["Maya Chen"]);
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.waitForURL(/\/employer\/dashboard/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.context().close();
}
