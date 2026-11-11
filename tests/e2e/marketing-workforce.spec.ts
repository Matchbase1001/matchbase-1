import { expect, test } from "@playwright/test";

test("public audiences keep their own pages", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Hire people");
  await expect(page.getByRole("link", { name: "Employees", exact: true })).not.toHaveAttribute("aria-current", "page");

  await page.goto("/work");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find work that fits your hours.");
  await expect(page.getByRole("link", { name: "Employees", exact: true })).toHaveAttribute("aria-current", "page");

  await page.goto("/employers");
  await expect(page.getByRole("link", { name: "Employers", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Create an employer account", exact: true }).first()).toHaveAttribute("href", "/employers/signup");

  await page.goto("/hiring");
  await expect(page.getByRole("link", { name: "Employees", exact: true })).not.toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Employers", exact: true })).not.toHaveAttribute("aria-current", "page");
});

test("public pages fit mobile screens and the menu closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/", "/employers", "/work"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto("/");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Open menu" }).click();
  const menu = page.getByRole("navigation", { name: "Mobile" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "Hiring", exact: true }).click();
  await expect(page).toHaveURL(/\/hiring$/);
  await expect(page.getByRole("navigation", { name: "Mobile" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Employees", exact: true })).not.toHaveAttribute("aria-current", "page");
});
