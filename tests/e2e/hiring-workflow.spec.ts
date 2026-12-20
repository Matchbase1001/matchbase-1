import { expect, test } from "@playwright/test";
import { resetDemo, signInAs } from "./helpers";

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ browser }) => {
  await resetDemo(browser);
});

test("a half-finished job is saved as a draft, found under Drafts, then finished and published", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/jobs/new");
  await maya.locator("#title").fill("Evening Kitchen Hand");
  await maya.getByRole("button", { name: "Save as draft" }).click();
  await maya.waitForURL(/\/employer\/jobs\?status=draft/);

  const row = maya.getByRole("row").filter({ hasText: "Evening Kitchen Hand" });
  await expect(row.getByText("Draft")).toBeVisible();
  await row.getByRole("button", { name: "Actions for Evening Kitchen Hand" }).click();
  await maya.getByRole("menuitem", { name: "Continue editing" }).click();
  await maya.waitForURL(/\/employer\/jobs\/new\?draft=/);
  await expect(maya.getByRole("heading", { level: 1, name: "Finish your draft" })).toBeVisible();
  await expect(maya.locator("#title")).toHaveValue("Evening Kitchen Hand");

  await maya.locator("#description").fill("Keep the kitchen running smoothly during the evening dinner service.");
  await maya.locator("#resp").fill("Wash up and prepare ingredients");
  await maya.locator("#suburb").fill("2010");
  await maya.getByRole("option", { name: /Surry Hills/ }).click();
  await maya.getByRole("button", { name: /Review job/ }).click();
  await maya.getByRole("button", { name: /Post job/ }).click();
  await maya.waitForURL(/\/employer\/jobs\/job_[^/?]+\?published=1/);

  await maya.goto("/employer/jobs?status=draft");
  await expect(maya.getByRole("row").filter({ hasText: "Evening Kitchen Hand" })).toHaveCount(0);
  await maya.context().close();
});

test("the job overview shows hiring progress and a short, scannable shortlist", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/jobs/job_flagship");
  await expect(maya.getByText("Screening funnel")).toHaveCount(0);
  const pipeline = maya.getByTestId("hiring-pipeline");
  await expect(pipeline.getByRole("link", { name: /^Interview\s*\d+$/ })).toHaveAttribute("href", "/employer/jobs/job_flagship/applications?stage=interview");
  await expect(pipeline.getByText("Needs your attention")).toBeVisible();
  await expect(maya.getByTestId("shortlist-highlights").first()).toBeVisible();
  await maya.context().close();
});

test("reviewing a candidate: resume, mark for review, and moving stage", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/candidates/app_sam_flagship");

  await maya.getByRole("button", { name: "Resume" }).click();
  const resume = maya.getByRole("dialog", { name: "Jonah Kim's resume" });
  await expect(resume.getByText("Sam-Rivera-Resume.pdf")).toBeVisible();
  await expect(resume.getByTestId("resume-preview").getByRole("heading", { name: "Jonah Kim" })).toBeVisible();
  await maya.keyboard.press("Escape");

  await maya.getByRole("button", { name: "Mark for review" }).click();
  await expect(maya.getByRole("button", { name: "Marked for review" })).toBeVisible();

  await maya.getByRole("button", { name: "Move stage" }).click();
  const move = maya.getByRole("dialog", { name: "Move to a different stage" });
  await move.getByLabel("New stage").selectOption("interview");
  await move.getByRole("button", { name: "Confirm move" }).click();
  await expect(move).toBeHidden();
  await expect(maya.getByText("Moved to Interview")).toBeVisible();

  await maya.goto("/employer/jobs/job_flagship/applications?sort=recent");
  const rows = maya.locator("tbody tr");
  await expect(rows.filter({ hasText: "Jonah Kim" }).getByText("Marked for review")).toBeVisible();
  const marked = await rows.evaluateAll((trs) => trs.map((tr) => (tr.textContent ?? "").includes("Marked for review")));
  expect(marked.indexOf(false)).toBeGreaterThan(0);
  expect(marked.slice(marked.indexOf(false))).not.toContain(true);

  const stages = maya.getByTestId("stage-tabs");
  for (const label of ["Applied", "Screening", "Clarification requested", "Ready for review", "Shortlisted", "Interview", "Offer", "Hired", "Closed / not progressing"]) {
    await expect(stages.getByRole("link", { name: new RegExp(`^${label.replace("/", "\\/")} \\d+$`) })).toBeVisible();
  }
  await stages.getByRole("link", { name: /^Interview \d+$/ }).click();
  await expect(maya).toHaveURL(/stage=interview/);
  await expect(maya.locator("tbody tr").filter({ hasText: "Jonah Kim" })).toHaveCount(1);
  await maya.context().close();
});
