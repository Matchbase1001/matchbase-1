import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("hiring managers are limited to assigned jobs and can't change settings or billing", async ({ browser }) => {
  const priya = await signInAs(browser, "Priya Raman");
  await priya.goto("/employer/jobs");
  await expect(priya.getByText("Senior Frontend Engineer")).toHaveCount(0);

  await priya.goto("/employer/settings");
  await expect(priya.getByText("You don't have access to this page")).toBeVisible();

  await priya.goto("/employer/billing");
  await expect(priya.getByText("You don't have access to this page")).toBeVisible();
  await expect(priya.getByLabel("Personal passcode")).toHaveCount(0);
  await expect(priya.getByRole("button", { name: /^(Upgrade|Switch) to (Free|Growth|Business)$/ })).toHaveCount(0);
  await expect(priya.getByRole("navigation", { name: "Employer navigation" }).first().getByRole("link", { name: "Billing" })).toHaveCount(0);

  const res = await priya.request.get("/employer/analytics/export");
  expect(res.status()).toBe(403);
});

test("other organisations' candidates and the admin area return 404", async ({ browser }) => {
  const daniel = await signInAs(browser, "Daniel Okafor");
  const admin = await daniel.goto("/admin");
  expect(admin?.status()).toBe(404);

  const sam = await signInAs(browser, "Sam Rivera");
  const employerPage = await sam.goto("/employer/candidates/app_sam_flagship");
  expect(employerPage?.url()).not.toContain("/employer/candidates/");
});

test("platform admin sees aggregates without candidate details", async ({ browser }) => {
  const alex = await signInAs(browser, "Alex Morgan");
  await alex.goto("/admin");
  await expect(alex.getByRole("heading", { name: "Platform overview" })).toBeVisible();
  await expect(alex.getByText("Sam Rivera")).toHaveCount(0);
  const candidatePage = await alex.goto("/employer/candidates/app_sam_flagship");
  expect(candidatePage?.url()).not.toContain("/employer/candidates/");
});

test("public application page is reachable without signing in", async ({ page }) => {
  await page.goto("/apply/retail-team-member-pitt-street-flagship-ship");
  await expect(page.getByRole("heading", { name: /Retail Team Member/ })).toBeVisible();
});
