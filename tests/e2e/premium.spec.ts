import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("Premium is available to job seekers and employees, fails closed at checkout, and a demo switch is not a charge", async ({ browser }) => {
  const page = await signInAs(browser, "Jonah Kim");
  await page.goto("/candidate/dashboard");
  const pausedPremium = page.getByRole("button", { name: "Matchbase Premium, coming soon" });
  if (await pausedPremium.count()) {
    await expect(pausedPremium).toBeDisabled();
    await expect(page.getByText("Interview practice").first()).toBeVisible();
    await page.goto("/candidate/premium");
    await expect(page).toHaveURL(/\/candidate\/dashboard/);
    await page.goto("/candidate/interview");
    await expect(page).toHaveURL(/\/candidate\/dashboard/);
    await page.goto("/candidate/profile");
    await expect(page.getByRole("button", { name: /Resume Builder/ })).toBeDisabled();
    await page.goto("/candidate/settings");
    await expect(page.getByRole("button", { name: /Premium billing/ })).toBeDisabled();
    await page.context().close();
    const employer = await signInAs(browser, "Andy Kang");
    await employer.goto("/employer/dashboard");
    await expect(employer.getByRole("button", { name: /Matchbase Premium/ })).toHaveCount(0);
    await employer.context().close();
    return;
  }
  await expect(page.getByRole("button", { name: "Matchbase Premium" })).toBeVisible();
  await page.getByRole("button", { name: "Matchbase Premium" }).click();
  const premium = page.getByRole("dialog");
  await expect(premium.getByRole("heading", { name: "Jobs that match your skillset" })).toBeVisible();
  await expect(premium.getByRole("link", { name: "Join Premium" })).toBeVisible();
  await premium.getByRole("button", { name: "Next feature" }).click();
  await expect(premium.getByRole("heading", { name: "Resume Builder" })).toBeVisible();
  await premium.getByRole("button", { name: "Next feature" }).click();
  await premium.getByRole("button", { name: "Next feature" }).click();
  await premium.getByRole("button", { name: "Next feature" }).click();
  await expect(premium.getByRole("heading", { name: "Jobs that match your skillset" })).toBeVisible();
  await premium.getByRole("button", { name: "Close" }).click();
  await expect(premium).toBeHidden();

  await page.goto("/candidate/employee");
  await expect(page.getByRole("button", { name: "Matchbase Premium" })).toBeVisible();
  await page.getByRole("button", { name: "Matchbase Premium" }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: "Join Premium" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

  await page.goto("/candidate/premium/checkout");
  await expect(page.getByRole("link", { name: /Monthly/ })).toContainText("A$19");
  await expect(page.getByRole("link", { name: /Annual/ })).toContainText("A$149");
  await expect(page.getByRole("button", { name: "Stripe is not configured" })).toBeDisabled();

  await page.goto("/candidate/premium/billing");
  await page.getByRole("button", { name: "Turn on demo Premium" }).click();
  await expect(page.getByText("Demo entitlement")).toBeVisible();
  await expect(page.getByText("No invoices yet")).toBeVisible();

  await page.goto("/candidate/premium/resume");
  await expect(page.getByRole("heading", { name: "Resume Builder" })).toBeVisible();
  await page.goto("/candidate/interview");
  await expect(page.getByRole("heading", { name: "Interview practice" })).toBeVisible();

  await page.goto("/candidate/premium/billing");
  await page.getByRole("button", { name: "Turn off demo Premium" }).click();
  await expect(page.getByText("No subscription yet.")).toBeVisible();
  await page.context().close();

  const employer = await signInAs(browser, "Andy Kang");
  await employer.goto("/employer/dashboard");
  await expect(employer.getByRole("button", { name: "Matchbase Premium" })).toHaveCount(0);
  await employer.context().close();
});
