import { expect, test } from "@playwright/test";
import { resetDemo, signInAs, type Persona } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

const CASES: { persona: Persona; title: string; responsibility: string }[] = [
  { persona: "Priya Raman", title: "Store Opening Supervisor", responsibility: "Open the store and brief the morning team" },
  { persona: "Daniel Okafor", title: "Visual Merchandiser", responsibility: "Refresh window displays for each seasonal launch" },
];

for (const { persona, title, responsibility } of CASES) {
  test(`${persona} can create and publish a job from Jobs → New job`, async ({ browser }) => {
    const page = await signInAs(browser, persona);
    await page.goto("/employer/dashboard");
    await expect(page.getByRole("link", { name: /New job/ })).toBeVisible();

    await page.goto("/employer/jobs");
    await page.getByRole("link", { name: /New job/ }).click();
    await page.waitForURL(/\/employer\/jobs\/new/);
    await page.locator("#title").fill(title);
    await page.locator("#description").fill(`Join our Pitt Street team as a ${title.toLowerCase()} and help customers every day.`);
    await page.locator("#resp").fill(responsibility);
    await page.locator("#suburb").fill("2010");
    await page.getByRole("option", { name: /Surry Hills/ }).click();
    await page.getByRole("button", { name: /Review job/ }).click();
    await expect(page.getByText("Candidate preview")).toBeVisible();
    await expect(page.getByText("An admin can post this job.")).toHaveCount(0);
    await page.getByRole("button", { name: /Post job/ }).click();
    await page.waitForURL(/\/employer\/jobs\/job_[^/?]+\?published=1/);

    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("button", { name: "Job actions" })).toBeVisible();
    const href = await page.getByRole("link", { name: "Preview Job" }).getAttribute("href");
    expect(href).toMatch(/^\/apply\//);

    await page.goto("/employer/jobs");
    await expect(page.getByRole("link", { name: title })).toBeVisible();

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(href!);
    await expect(visitor.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(visitor.getByText(responsibility)).toBeVisible();
    await expect(visitor.getByRole("button", { name: "Apply now" })).toBeVisible();
    await expect(visitor.getByRole("heading", { name: "Apply for this role" })).toHaveCount(0);
  });
}

test("candidates still can't reach job creation", async ({ browser }) => {
  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/employer/jobs/new");
  expect(new URL(sam.url()).pathname).not.toBe("/employer/jobs/new");
});
