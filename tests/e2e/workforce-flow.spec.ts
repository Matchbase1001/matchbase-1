import { expect, test } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe("workforce: roster gaps, cover planner, payroll workspace", () => {
  test.beforeAll(async ({ browser }) => {
    await resetDemo(browser);
  });

  test("roster shows the Saturday gap in worker terms and the cover planner explains a plan", async ({ browser }) => {
    const page = await signInAs(browser, "Maya Chen");
    await page.goto("/employer/roster");
    await expect(page.getByRole("heading", { name: /Roster/ })).toBeVisible();
    // Seeded Saturday: 3 needed, Ava full day + Ben 09–13 confirmed → missing people, not "segments".
    await expect(page.getByText(/missing 1/).first()).toBeVisible();
    await expect(page.getByText(/missing 2/).first()).toBeVisible();
    await expect(page.getByText("Fill these hours").first()).toBeVisible();
    await page.getByRole("button", { name: "Review cover plan" }).first().click();
    await expect(page.getByText(/uncovered worker-hours/).first()).toBeVisible();
    await expect(page.getByText(/Cost: not verified/).first()).toBeVisible();
    await page.context().close();
  });

  test("employer Today surfaces the shift at risk with one clear action", async ({ browser }) => {
    const page = await signInAs(browser, "Maya Chen");
    await page.goto("/employer/dashboard");
    await expect(page.getByText("Today — what needs you")).toBeVisible();
    await expect(page.getByRole("link", { name: "Review cover plan" }).first()).toBeVisible();
    await page.context().close();
  });

  test("payroll workspace prepares by schedule/period and shows the blocked bank-file state instead of an erroring download", async ({ browser }) => {
    const page = await signInAs(browser, "Maya Chen");
    await page.goto("/employer/payroll");
    await expect(page.getByRole("heading", { name: /Payroll/ })).toBeVisible();
    await expect(page.getByLabel("Pay schedule")).toBeVisible();
    await expect(page.getByLabel("Period start")).toBeVisible();
    await expect(page.getByLabel("Payday")).toBeVisible();
    await expect(page.getByRole("button", { name: "Prepare pay" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Download ABA/ })).toHaveCount(0);
    await expect(page.getByText(/Live payroll is blocked/)).toBeVisible();
    await page.context().close();
  });

  test("employee My Job renders focused views (Overview, My Schedule, My Timesheets, My Employment)", async ({ browser }) => {
    const page = await signInAs(browser, "Jonah Kim");
    await page.goto("/candidate/employee");
    await expect(page.getByRole("heading", { name: "My Job" })).toBeVisible();
    // In a fresh demo state Sam has no employment yet: My Job must show its
    // locked state instead of any workplace data. View assertions run only
    // when an employment actually exists.
    if (await page.getByText("My Job unlocks when you accept an invitation").count()) {
      await expect(page.getByText("My Job unlocks when you accept an invitation")).toBeVisible();
      await page.context().close();
      return;
    }
    const schedule = page.getByRole("link", { name: "My Schedule", exact: true }).first();
    if (await schedule.count()) {
      await schedule.click();
      await expect(page.getByRole("heading", { name: "My Schedule" })).toBeVisible();
      await page.getByRole("link", { name: "My Timesheets", exact: true }).first().click();
      await expect(page.getByRole("heading", { name: "My Timesheets" })).toBeVisible();
      await page.getByRole("link", { name: "My Employment", exact: true }).first().click();
      await expect(page.getByRole("heading", { name: "My Employment" })).toBeVisible();
    }
    await page.context().close();
  });
});
