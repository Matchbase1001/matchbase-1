import { expect, test } from "@playwright/test";

test("the main site serves both audiences and preserves separate sign-in routes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find work that fits.Build a team that works.");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Get Started" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");

  await header.getByRole("link", { name: "For employers" }).click();
  await expect(page).toHaveURL(/\/employers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hire for the hours your team needs." })).toBeVisible();
  await expect(header.getByRole("link", { name: "For employers" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Get Started" })).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/employers/login");

  await header.getByRole("link", { name: "For job seekers" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Find work that fits.Build a team that works.");
});

test("old marketing addresses move to the right site", async ({ page }) => {
  for (const [from, to] of [
    ["/pricing", /\/employers\/pricing$/],
    ["/features", /\/employers\/features$/],
    ["/solutions", /\/employers\/solutions$/],
    ["/for-employers", /\/employers$/],
    ["/for-candidates", /\/$/],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(to);
  }
  await expect((await page.request.get("/employers/pricing")).status()).toBe(200);
});

test("signed-out visitors are sent to the sign-in page for their side", async ({ page }) => {
  await page.goto("/employer/dashboard");
  await expect(page).toHaveURL(/\/employers\/login\?next=%2Femployer%2Fdashboard/);
  await page.goto("/candidate/dashboard");
  await expect(page).toHaveURL(/^[^?]*\/login\?next=%2Fcandidate%2Fdashboard/);
  await expect(page).not.toHaveURL(/\/employers\//);
});

test("signing up on the job seeker site creates a job seeker, never an employer", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.locator("#organisation")).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.locator("#name").fill("Casey Seeker");
  await page.locator("#email").fill(`casey.${Date.now()}@example.com`);
  await page.locator("#password").fill("correct-horse-battery");
  await page.locator("#confirmPassword").fill("correct-horse-battery");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  const code = (await page.locator("[role=status] .font-mono").textContent())!.trim();
  await page.locator("#verificationCode").fill(code);
  await page.getByRole("button", { name: "Create free profile" }).click();
  await page.waitForURL(/\/candidate\//);
  expect((await page.goto("/employer/dashboard"))?.url()).not.toContain("/employer/dashboard");
});

test("the employer site signs people up as employers only", async ({ page }) => {
  await page.goto("/employers/signup");
  await expect(page.getByRole("heading", { name: "Create your employer account" })).toBeVisible();
  await expect(page.locator("#organisation")).toBeVisible();
  await expect(page.locator("#abn")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create free profile" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Create a job seeker profile" })).toHaveAttribute("href", "/signup");
});
