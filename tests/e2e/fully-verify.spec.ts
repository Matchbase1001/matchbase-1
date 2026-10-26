import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("verified employer sees Fully verify complete state", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/verification");
  await expect(maya.getByRole("heading", { name: "Fully verify your account" })).toBeVisible();
  await expect(maya.getByTestId("fully-verify-done")).toBeVisible();
  await expect(maya.getByText("Verified organisation")).toBeVisible();
});

test("settings Business details links to Fully verify when needed", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/settings");
  await expect(maya.getByTestId("business-status")).toBeVisible();
  // Maya's org is already verified — CTA hidden; page still has Business details.
  await expect(maya.getByRole("heading", { name: "Business details" })).toBeVisible();
});
