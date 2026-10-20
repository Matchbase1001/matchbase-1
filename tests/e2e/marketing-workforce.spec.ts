import { expect, test } from "@playwright/test";

test("both audiences can find their next step and see product status", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "I’m hiring", exact: true })).toHaveAttribute("href", "/employers");
  await expect(page.getByRole("link", { name: "I’m looking for work", exact: true })).toHaveAttribute("href", "/signup");
  await expect(page.getByText("8", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Features & status", exact: true }).click();
  await expect(page.getByRole("heading", { name: "From finding people to running your team" })).toBeVisible();
  await page.getByText("Can I run live Australian payroll?", { exact: true }).click();
  await expect(page.getByText(/Live pay runs, ATO STP reporting/)).toBeVisible();
  await page.goto("/employers");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hire for the hours your team needs.");
  await expect(page.getByRole("link", { name: "Create an employer account", exact: true }).first()).toHaveAttribute("href", "/employers/signup");
});

test("public pages fit mobile screens and mobile navigation works", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/employers"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "For employers", exact: true }).click();
  await expect(page).toHaveURL(/\/employers$/);
});
