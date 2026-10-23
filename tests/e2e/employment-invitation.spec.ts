import { expect, test } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

test("employer invites → candidate accepts in Messages → My Job unlocks", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/candidates/app_sam_flagship");
  await maya.getByRole("button", { name: /Invite to Northwind/ }).click();
  await maya.getByLabel(/Role title/).fill("Retail Team Member");
  await maya.getByRole("button", { name: "Send invitation" }).click();
  await expect(maya.getByText(/Invitation pending/)).toBeVisible();

  const sam = await signInAs(browser, "Jonah Kim");
  // Before accepting, My Job must still be locked.
  await sam.goto("/candidate/employee");
  await expect(sam.getByText(/My Job unlocks when you accept an invitation/)).toBeVisible();

  await sam.goto("/candidate/messages?view=hiring");
  await expect(sam.getByText("Company invitations")).toBeVisible();
  await sam.getByRole("button", { name: "Accept invitation" }).click();
  await expect(sam.getByRole("heading", { name: "Congratulations!" })).toBeVisible();
  await expect(sam.getByText(/Welcome to/)).toBeVisible();
  await sam.getByRole("button", { name: "Continue" }).click();
  await expect(sam.getByRole("heading", { name: "My Job" })).toBeVisible();
  await expect(sam.getByText("No upcoming shift rostered yet.")).toBeVisible();

  // Employer sees the accepted state on the applicant page.
  await maya.goto("/employer/candidates/app_sam_flagship");
  await expect(maya.getByText(/Joined .* · Retail Team Member/)).toBeVisible();

  await maya.context().close();
  await sam.context().close();
});
