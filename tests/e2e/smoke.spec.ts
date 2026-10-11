import { expect, test } from "@playwright/test";
import { signInAs, type Persona } from "./helpers";

const PAGES: { persona: Persona; path: string; heading: RegExp }[] = [
  { persona: "Maya Chen", path: "/employer/interviews", heading: /Interviews/ },
  { persona: "Maya Chen", path: "/employer/candidates/compare?ids=app_0022t,app_0022u", heading: /Compare/ },
  { persona: "Maya Chen", path: "/employer/talent-pool/cand_0000a", heading: /.+/ },
  { persona: "Maya Chen", path: "/employer/billing", heading: /Billing/ },
  { persona: "Maya Chen", path: "/employer/settings", heading: /Settings/ },
  { persona: "Sam Rivera", path: "/candidate/messages", heading: /.+/ },
  { persona: "Alex Morgan", path: "/admin", heading: /.+/ },
];

test("an anonymous applicant can open their private status link", async ({ page }) => {
  await page.goto("/apply/retail-team-member-pitt-street-flagship-ship");
  await page.getByLabel("Full name").fill("Smoke Test Applicant");
  await page.getByLabel("Email").fill(`smoke+${Date.now()}@example.com`);
  await page
    .getByRole("group", { name: /right to work/ })
    .getByText("Yes")
    .click();
  await page
    .getByRole("group", { name: /available on Saturdays/ })
    .getByText("No")
    .click();
  await page.getByRole("radiogroup", { name: "Monday" }).getByRole("radio", { name: "Available", exact: true }).click();
  await page.getByLabel(/Years of relevant experience/).fill("2");
  await page.getByRole("checkbox", { name: /may process my application/ }).click();
  await page.getByRole("button", { name: "Submit application" }).click();

  await page.getByRole("link", { name: /Answer now|View status/ }).click();
  await page.waitForURL(/\/status\//);
  await expect(page.getByText(/Retail Team Member/).first()).toBeVisible();
  await expect(page.getByText("This link is invalid or has expired")).toHaveCount(0);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
});

for (const { persona, path, heading } of PAGES) {
  test(`${persona} can load ${path}`, async ({ browser }) => {
    const page = await signInAs(browser, persona);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await page.context().close();
  });
}
