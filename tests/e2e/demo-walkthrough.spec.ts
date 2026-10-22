import { expect, test } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

test("clarification loop: missing information becomes a confirmed match", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/candidates/app_sam_flagship");
  await expect(maya.getByText("Missing information").first()).toBeVisible();
  await maya.getByRole("button", { name: /Request clarification/ }).click();
  await expect(maya.getByText(/^Sent \d question/)).toBeVisible();

  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/candidate/messages");
  const card = sam.locator("[data-clarification]").first();
  await expect(card).toBeVisible();
  const time = card.locator('input[type="time"]');
  if (await time.count()) {
    await time.fill("20:00");
    await card.getByRole("button", { name: /Send answer/ }).click();
  } else {
    await card.getByRole("button", { name: "Yes" }).click();
  }
  await expect(sam.locator("[data-clarification]")).toHaveCount(0);

  await maya.reload();
  await expect(maya.getByText("Meets essentials").first()).toBeVisible();
  await expect(maya.getByText(/answer/i).first()).toBeVisible();
});

test("retired simulator and matching pages redirect to the dashboard", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  for (const path of ["/employer/simulator?job=job_flagship", "/employer/matching"]) {
    await maya.goto(path);
    await expect(maya).toHaveURL(/\/employer\/dashboard$/);
  }
  const nav = maya.getByRole("complementary", { name: "Employer navigation" });
  // Dashboard is the Workplace workspace home; switch to Hiring for its Overview.
  await nav.getByRole("button", { name: "Hiring", exact: true }).click();
  await expect(maya).toHaveURL(/\/employer\/hiring$/);
  await expect(nav.getByRole("link", { name: "Jobs" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Talent" })).toBeVisible();
  // Hiring approvals are a workflow inside Hiring, not a primary tab.
  await expect(maya.getByRole("link", { name: "All hiring approvals" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /Simulator|Matching/ })).toHaveCount(0);
});
