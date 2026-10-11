import { expect, type Browser, type Page } from "@playwright/test";

export type Persona = "Maya Chen" | "Daniel Okafor" | "Priya Raman" | "Sam Rivera" | "Alex Morgan";

/** Signs in through the demo persona picker on /login, in a fresh browser context. */
export async function signInAs(browser: Browser, persona: Persona): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByRole("button", { name: new RegExp(persona) }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return page;
}

/** Restores seeded demo data via Settings (owner of a demo organisation). */
export async function resetDemo(browser: Browser) {
  const page = await signInAs(browser, "Maya Chen");
  await page.goto("/employer/settings");
  await page.getByRole("button", { name: "Reset demo data" }).click();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.waitForURL(/\/employer\/dashboard/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.context().close();
}
