import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// Without ABR_GUID the demo ABR registry is used (checksum-valid fixtures).
test("employer signup requires Verify ABN match, then demo email code, then create", async ({ page, browser }) => {
  await page.goto("/employers/signup");
  await page.locator("#name").fill("Riley Tester");
  await page.locator("#organisation").fill("Riley's Hardware");
  await page.locator("#abn").fill("51 824 753 557");
  await page.getByRole("button", { name: "Verify ABN" }).click();
  await expect(page.getByText("That isn't a valid ABN. Check the digits and try again.")).toBeVisible();

  // Mismatch: active ABN, wrong org name → must retry; Continue stays disabled.
  await page.locator("#organisation").fill("Riley's Hardware");
  await page.locator("#abn").fill("51 000 000 761");
  await page.getByRole("button", { name: "Verify ABN" }).click();
  const panel = page.getByTestId("abn-result");
  await expect(panel.getByRole("heading", { name: "Organisation name doesn't match this ABN" })).toBeVisible();
  await expect(panel.getByText("OFFICEWORKS LTD")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();

  await panel.getByRole("button", { name: "Go back and edit" }).click();
  await page.locator("#organisation").fill("Officeworks");
  await page.locator("#abn").fill("51 000 000 761");
  await page.getByRole("checkbox", { name: "We trade under a different name" }).check();
  await page.locator("#tradingName").fill("Officeworks Sydney");
  await page.locator("#workplace").fill("Newtown store");
  await page.getByRole("button", { name: "Verify ABN" }).click();

  await expect(panel.getByRole("heading", { name: "Is this your organisation?" })).toBeVisible();
  await expect(panel.getByText("ABN verified")).toBeVisible();
  await panel.getByRole("radio", { name: /Yes, we're OFFICEWORKS LTD/ }).check();

  await page.locator("#email").fill(`riley.${Date.now()}@example.com`);
  await page.locator("#password").fill("correct-horse-battery");
  await page.locator("#confirmPassword").fill("correct-horse-battery");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  const create = page.getByRole("button", { name: "Create employer account" });
  await expect(create).toBeEnabled();
  const code = (await page.locator("[role=status] .font-mono").textContent())!.trim();
  await page.locator("#verificationCode").fill(code);
  await create.click();
  await page.waitForURL(/\/employer\/dashboard/);

  await page.goto("/employer/jobs/new");
  await page.locator("#title").fill("Weekend Store Assistant");
  await page.locator("#description").fill("Help customers find the right tools and keep the store tidy at the weekend.");
  await page.locator("#resp").fill("Serve customers at the counter");
  await page.locator("#suburb").fill("2010");
  await page.getByRole("option", { name: /Surry Hills/ }).click();
  await page.getByRole("button", { name: /Review job/ }).click();
  // abn_validated still cannot publish publicly until business_verified.
  await expect(page.getByTestId("publish-blocked")).toBeVisible();
  await expect(page.getByRole("button", { name: /Post job/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Save as draft/ }).click();
  await page.waitForURL(/\/employer\/jobs\?status=draft/);

  const alex = await signInAs(browser, "Alex Morgan");
  await alex.goto("/admin/businesses");
  const card = alex.getByTestId(/^business-/).filter({ hasText: "Officeworks" });
  await card.getByRole("button", { name: "Verify business" }).click();
  const dialog = alex.getByRole("dialog");
  await dialog.getByLabel("Reviewer note").fill("Checked ASIC extract and spoke to the owner.");
  await dialog.getByRole("button", { name: "Verify business" }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await page.getByRole("button", { name: "Job actions" }).click();
  await page.getByRole("menuitem", { name: /Publish/ }).click();
  await expect(page.getByText("Job open")).toBeVisible();
});
