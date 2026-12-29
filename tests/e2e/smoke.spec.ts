import { expect, test } from "@playwright/test";
import { signInAs, type Persona } from "./helpers";

const PAGES: { persona: Persona; path: string; heading: RegExp }[] = [
  { persona: "Maya Chen", path: "/employer/interviews", heading: /Interviews/ },
  { persona: "Maya Chen", path: "/employer/candidates/compare?ids=app_0022t,app_0022u", heading: /Compare/ },
  { persona: "Maya Chen", path: "/employer/talent-pool/cand_0000a", heading: /.+/ },
  { persona: "Maya Chen", path: "/employer/billing", heading: /Plans & billing/ },
  { persona: "Maya Chen", path: "/employer/settings", heading: /Settings/ },
  { persona: "Jonah Kim", path: "/candidate/messages", heading: /.+/ },
];

test("a signed-out visitor must create an account before applying", async ({ page }) => {
  await page.goto("/apply/retail-team-member-pitt-street-flagship-ship");
  await expect(page.getByRole("heading", { name: /Retail Team Member/ })).toBeVisible();
  await expect(page.getByLabel("Full name")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply now" }).click();
  await expect(page.getByText("Please create an account to apply to Retail Team Member — Pitt Street Flagship.")).toBeVisible();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("Please create an account to apply to Retail Team Member — Pitt Street Flagship.")).toHaveCount(0);
  await page.getByRole("button", { name: "Apply now" }).click();
  await page.getByRole("link", { name: "Create account" }).click();
  await page.waitForURL(/\/signup\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/apply/retail-team-member-pitt-street-flagship-ship");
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
