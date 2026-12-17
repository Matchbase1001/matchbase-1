import { expect, test, type Page } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

async function writeJob(page: Page, title: string, description: string, responsibility: string, pay?: { from: string; to: string }) {
  await page.goto("/employer/jobs/new");
  await page.locator("#title").fill(title);
  await page.locator("#description").fill(description);
  await page.locator("#resp").fill(responsibility);
  await page.locator("#suburb").fill("2010");
  await page.getByRole("option", { name: /Surry Hills/ }).click();
  if (pay) {
    await page.locator("#smin").fill(pay.from);
    await page.locator("#smax").fill(pay.to);
  }
  await page.getByRole("button", { name: /Review job/ }).click();
}

async function publishJob(page: Page) {
  await page.getByRole("button", { name: /Post job/ }).click();
  await page.waitForURL(/\/employer\/jobs\/job_[^/?]+\?published=1/);
  return (await page.getByRole("link", { name: "Preview Job" }).getAttribute("href"))!;
}

test("a published job advertisement is public and listed for candidates", async ({ browser }) => {
  const title = "Weekend Florist Assistant";
  const description = "Help our florists prepare bouquets and serve customers at the weekend markets.";
  const responsibility = "Arrange seasonal bouquets for market customers";

  const maya = await signInAs(browser, "Maya Chen");
  await writeJob(maya, title, description, responsibility);
  await expect(maya.getByText("Candidate preview")).toBeVisible();
  await expect(maya.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(maya.getByText(responsibility)).toBeVisible();
  await maya.getByRole("button", { name: /Post job/ }).click();
  await maya.waitForURL(/\/employer\/jobs\/job_[^/?]+\?published=1/);

  const href = await maya.getByRole("link", { name: "Preview Job" }).getAttribute("href");
  expect(href).toMatch(/^\/apply\//);

  await maya.getByRole("button", { name: "Preview Job" }).click();
  const preview = maya.getByRole("dialog", { name: "Preview Job" });
  await expect(preview.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(preview.getByText(responsibility)).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Apply for this role" })).toHaveCount(0);
  await maya.keyboard.press("Escape");

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(href!);
  await expect(visitor.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(visitor.getByText(description)).toBeVisible();
  await expect(visitor.getByText(responsibility)).toBeVisible();
  await expect(visitor.getByRole("button", { name: "Apply now" })).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Apply for this role" })).toHaveCount(0);

  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/candidate/jobs");
  await sam.getByRole("link", { name: new RegExp(title) }).click();
  await expect(sam.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(sam.getByText(responsibility)).toBeVisible();

  await maya.getByRole("button", { name: "Job actions" }).click();
  await maya.getByRole("menuitem", { name: /Pause applications/ }).click();
  await expect(maya.getByText("Paused").first()).toBeVisible();

  await visitor.reload();
  await expect(visitor.getByText("This job is no longer accepting applications.")).toBeVisible();
  await expect(visitor.getByText(responsibility)).toHaveCount(0);
  await sam.goto("/candidate/jobs");
  await expect(sam.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);

  await maya.getByRole("button", { name: "Job actions" }).click();
  await maya.getByRole("menuitem", { name: /Reopen/ }).click();
  await expect(maya.getByText("Open", { exact: true }).first()).toBeVisible();
  await sam.goto("/candidate/jobs");
  await expect(sam.getByRole("link", { name: new RegExp(title) })).toBeVisible();
});

test("a job without pay shows no pay on its advertisement or job card", async ({ browser }) => {
  const title = "Gallery Front Desk Host";
  const maya = await signInAs(browser, "Maya Chen");
  await writeJob(maya, title, "Welcome gallery visitors, answer questions and look after the front desk.", "Greet visitors and manage bookings");
  await expect(maya.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(maya.getByTestId("job-pay")).toHaveCount(0);
  const href = await publishJob(maya);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(href);
  await expect(visitor.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(visitor.getByText(/hrs\/week/)).toBeVisible();
  await expect(visitor.getByTestId("job-pay")).toHaveCount(0);
  await expect(visitor.getByText(/\$\d/)).toHaveCount(0);

  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/candidate/jobs");
  const card = sam.getByRole("link", { name: new RegExp(title) });
  await expect(card).toBeVisible();
  await expect(card.getByTestId("job-pay")).toHaveCount(0);
  await expect(card.getByText(/\$\d/)).toHaveCount(0);
});

test("a job with pay shows it, and clearing pay removes it from the advertisement", async ({ browser }) => {
  const title = "Market Stall Assistant";
  const maya = await signInAs(browser, "Maya Chen");
  await writeJob(maya, title, "Set up the stall, serve customers and handle payments at the Saturday market.", "Set up and pack down the stall", { from: "28", to: "32" });
  await expect(maya.getByTestId("job-pay")).toHaveText("A$28.00–A$32.00/hr");
  const href = await publishJob(maya);
  const jobUrl = maya.url().split("?")[0];

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(href);
  await expect(visitor.getByTestId("job-pay")).toHaveText("A$28.00–A$32.00/hr");

  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/candidate/jobs");
  await expect(sam.getByRole("link", { name: new RegExp(title) }).getByTestId("job-pay")).toHaveText("A$28.00–A$32.00/hr");

  // Editing another field keeps the pay.
  await maya.goto(`${jobUrl}?tab=details`);
  await expect(maya.locator("#smin")).toHaveValue("28");
  await maya.locator("#department").fill("Front of house");
  await maya.getByRole("button", { name: /Save details/ }).click();
  await expect(maya.getByText("Job details saved")).toBeVisible();
  await visitor.reload();
  await expect(visitor.getByTestId("job-pay")).toHaveText("A$28.00–A$32.00/hr");

  // Clearing both pay fields removes pay from the advertisement.
  await maya.locator("#smin").fill("");
  await maya.locator("#smax").fill("");
  await maya.getByRole("button", { name: /Save details/ }).click();
  await expect(maya.getByText("Job details saved").last()).toBeVisible();
  await expect.poll(async () => (await visitor.reload(), await visitor.getByTestId("job-pay").count())).toBe(0);
  await expect(visitor.getByText(/\$\d/)).toHaveCount(0);
  await sam.goto("/candidate/jobs");
  await expect(sam.getByRole("link", { name: new RegExp(title) }).getByTestId("job-pay")).toHaveCount(0);
});

test("a draft job stays private", async ({ browser }) => {
  const title = "Draft Pastry Chef";
  const maya = await signInAs(browser, "Maya Chen");
  await writeJob(maya, title, "Bake pastries and breads for the café counter each morning.", "Prepare the morning pastry range");
  await maya.getByRole("button", { name: /Save as draft/ }).click();
  await maya.waitForURL(/\/employer\/jobs\?status=draft/);
  const edit = maya.getByRole("row").filter({ hasText: title }).getByRole("link", { name: "Continue editing" });
  const id = new URL((await edit.getAttribute("href"))!, maya.url()).searchParams.get("draft")!;
  await maya.goto(`/employer/jobs/${id}`);
  await expect(maya.getByTestId("draft-banner")).toBeVisible();
  await maya.getByRole("button", { name: "Preview Job" }).click();
  const preview = maya.getByRole("dialog", { name: "Preview Job" });
  await expect(preview.getByText("This is how candidates will see your job once it's open.")).toBeVisible();
  await expect(preview.getByRole("heading", { level: 1, name: title })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  const res = await visitor.goto(`/apply/draft-pastry-chef-${id.slice(-6)}`);
  expect(res?.status()).toBe(404);

  const sam = await signInAs(browser, "Jonah Kim");
  await sam.goto("/candidate/jobs");
  await expect(sam.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  const detail = await sam.goto(`/candidate/jobs/${id}`);
  expect(detail?.status()).toBe(404);
});
