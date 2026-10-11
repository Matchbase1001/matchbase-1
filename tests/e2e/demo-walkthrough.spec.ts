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

  const sam = await signInAs(browser, "Sam Rivera");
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

test("simulator previews a relaxed requirement without changing the live job", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/simulator?job=job_flagship");
  await maya.getByRole("button", { name: /Make “Saturday availability until 8 PM” preferred/ }).click();
  await maya.getByRole("button", { name: "Run simulation" }).click();
  await expect(maya.getByText(/newly meet/i).first()).toBeVisible();

  await maya.goto("/employer/jobs/job_flagship");
  await expect(maya.getByText("Saturday availability until 8 PM").first()).toBeVisible();
  await expect(maya.getByText(/Essential/).first()).toBeVisible();
});

test("workforce puzzle recommends a plan and never claims compliance", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/workforce?plan=plan_flagship");
  await expect(maya.getByRole("radio").first()).toBeVisible();
  await expect(maya.getByText(/not a compliance check/i).first()).toBeVisible();
  await expect(maya.getByText(/\bcompliant\b/i)).toHaveCount(0);
});
