import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

// The e2e server runs without ABR_GUID, so every ABN check reports the registry as unavailable.
test("employer signup without the ABR goes to manual review: drafts only, nothing called verified until a reviewer checks it", async ({ page, browser }) => {
  await page.goto("/employers/signup");
  await page.locator("#name").fill("Riley Tester");
  await page.locator("#organisation").fill("Riley's Hardware");
  await page.locator("#abn").fill("51 824 753 557");
  await page.locator("#email").fill(`riley.${Date.now()}@example.com`);
  await page.locator("#password").fill("correct-horse-battery");
  await page.locator("#confirmPassword").fill("correct-horse-battery");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That isn't a valid ABN. Check the digits and try again.")).toBeVisible();

  await page.locator("#abn").fill("84 000 000 083");
  await page.getByRole("checkbox", { name: "We trade under a different name" }).check();
  await page.locator("#tradingName").fill("Riley Hardware Store");
  await page.locator("#workplace").fill("Newtown store");
  await page.getByRole("button", { name: "Continue" }).click();

  const panel = page.getByTestId("abn-result");
  await expect(panel.getByRole("heading", { name: "We couldn't check your ABN just now" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByText(/verified/i)).toHaveCount(0);
  const create = page.getByRole("button", { name: "Create employer account" });
  await expect(create).toBeDisabled();

  // Going back keeps what was typed.
  await panel.getByRole("button", { name: "Go back and edit" }).click();
  await expect(page.locator("#tradingName")).toHaveValue("Riley Hardware Store");
  await page.getByRole("button", { name: "Check ABN" }).click();
  await panel.getByRole("radio", { name: "Continue and ask for a manual review" }).check();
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
  await page.getByRole("button", { name: /^Continue/ }).click();
  await page.getByRole("button", { name: /Review job/ }).click();
  await expect(page.getByTestId("publish-blocked")).toBeVisible();
  await expect(page.getByRole("button", { name: /Post job/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Save as draft/ }).click();
  await page.waitForURL(/\/employer\/jobs\?status=draft/);

  await page.getByRole("button", { name: "Job actions" }).click();
  await expect(page.getByRole("menuitem", { name: /Publish/ })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  // A Matchbase reviewer verifies the business by hand; then publishing opens.
  const alex = await signInAs(browser, "Alex Morgan");
  await alex.goto("/admin/businesses");
  const card = alex.getByTestId(/^business-/).filter({ hasText: "Riley's Hardware" });
  await expect(card.getByText("Under review")).toBeVisible();
  await card.getByRole("button", { name: "Verify business" }).click();
  const dialog = alex.getByRole("dialog");
  await dialog.getByLabel("Reviewer note").fill("Checked ASIC extract and spoke to the owner.");
  await dialog.getByRole("button", { name: "Verify business" }).click();
  await expect(dialog).toBeHidden();
  await alex.goto("/admin/businesses?status=verified");
  await expect(alex.getByTestId(/^business-/).filter({ hasText: "Riley's Hardware" }).getByText("Verified business")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Job actions" }).click();
  await page.getByRole("menuitem", { name: /Publish/ }).click();
  await expect(page.getByText("Job open")).toBeVisible();
});
