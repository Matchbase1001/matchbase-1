import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("Premium stays on Hiring, fails closed at checkout, and a demo switch is not a charge", async ({ browser }) => {
  const page = await signInAs(browser, "Jonah Kim");
  await page.goto("/candidate/dashboard");
  await expect(page.getByRole("link", { name: "Matchbase Premium" })).toBeVisible();

  await page.goto("/candidate/employee");
  await expect(page.getByRole("link", { name: "Matchbase Premium" })).toHaveCount(0);

  await page.goto("/candidate/premium/checkout");
  await expect(page.getByRole("link", { name: /Monthly/ })).toContainText("A$19");
  await expect(page.getByRole("link", { name: /Annual/ })).toContainText("A$149");
  await expect(page.getByRole("button", { name: "Stripe is not configured" })).toBeDisabled();

  await page.goto("/candidate/premium/billing");
  await page.getByRole("button", { name: "Turn on demo Premium" }).click();
  await expect(page.getByText("Demo entitlement")).toBeVisible();
  await expect(page.getByText("No invoices yet")).toBeVisible();

  await page.goto("/candidate/premium/resume");
  await page.getByRole("button", { name: "Create from profile" }).click();
  await expect(page).toHaveURL(/\/candidate\/premium\/resume\//);
  await expect(page.getByRole("link", { name: "Download PDF" })).toBeVisible();

  await page.goto("/candidate/premium/billing");
  await page.getByRole("button", { name: "Turn off demo Premium" }).click();
  await expect(page.getByText("No subscription yet.")).toBeVisible();
  await page.context().close();

  const employer = await signInAs(browser, "Andy Kang");
  await employer.goto("/employer/dashboard");
  await expect(employer.getByRole("link", { name: "Matchbase Premium" })).toHaveCount(0);
  await employer.context().close();
});
