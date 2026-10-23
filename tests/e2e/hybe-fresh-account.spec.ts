import { expect, test } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

test("Andy Kang lands on a fresh Hybe Collective employer account", async ({ browser }) => {
  const page = await signInAs(browser, "Andy Kang");
  await expect(page.getByText("Hybe Collective").first()).toBeVisible();
  await page.goto("/employer/jobs");
  await expect(page.getByText("No jobs here yet")).toBeVisible();
  await expect(page.getByText("Retail Team Member — Pitt Street Flagship")).toHaveCount(0);
  await page.context().close();
});
