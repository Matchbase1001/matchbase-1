import { expect, test, type Page } from "@playwright/test";
import { DEMO_PASSCODES, resetDemo, signInAs, unlock } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await resetDemo(browser);
});

async function editMember(maya: Page, name: string, change: (dialog: ReturnType<Page["getByRole"]>) => Promise<unknown>) {
  await maya.goto("/employer/team");
  await maya.getByRole("button", { name: `Edit ${name}` }).click();
  const dialog = maya.getByRole("dialog", { name: `Edit ${name}` });
  await change(dialog);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(maya.getByText("Team member updated")).toBeVisible();
}

test("a permission set can give one person billing, and they still need their passcode", async ({ browser }) => {
  const daniel = await signInAs(browser, "Daniel Okafor");
  await daniel.goto("/employer/billing");
  await expect(daniel.getByText("You don't have access to this page")).toBeVisible();

  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/team/permissions");
  await unlock(maya, DEMO_PASSCODES["Maya Chen"]);
  await maya.getByRole("button", { name: "Create permission set" }).click();
  const create = maya.getByRole("dialog", { name: "Create permission set" });
  await create.getByLabel("Name").fill("Recruiter + Billing");
  await create.getByRole("button", { name: /^Enhanced/ }).click();
  await create.getByRole("checkbox", { name: "Change the plan and payment details" }).click();
  await create.getByRole("button", { name: "Create", exact: true }).click();
  await expect(maya.getByTestId("permission-set-Recruiter + Billing")).toBeVisible();

  await editMember(maya, "Daniel Okafor", (d) => d.getByLabel("Permission set").selectOption({ label: "Recruiter + Billing" }));

  await daniel.goto("/employer/billing");
  await expect(daniel.getByRole("heading", { level: 1, name: "Billing" })).toBeVisible();
  await daniel.getByLabel("Personal passcode").fill("0000");
  await daniel.getByRole("button", { name: "Unlock" }).click();
  await expect(daniel.getByText(/That passcode isn't right\. 4 tries left/)).toBeVisible();
  await unlock(daniel, DEMO_PASSCODES["Daniel Okafor"]);
  await expect(daniel.getByRole("heading", { name: "Plans" })).toBeVisible();

  await daniel.getByRole("button", { name: "Lock now" }).click();
  await expect(daniel.getByLabel("Personal passcode")).toBeVisible();

  // Priya's set doesn't include billing, so no passcode gets her in.
  const priya = await signInAs(browser, "Priya Raman");
  await priya.goto("/employer/billing");
  await expect(priya.getByText("You don't have access to this page")).toBeVisible();
  await priya.goto("/employer/team");
  await expect(priya.getByText("You don't have access to this page")).toBeVisible();

  // Editing the set changes access for everyone in it.
  await maya.goto("/employer/team/permissions");
  await maya.getByTestId("permission-set-Recruiter + Billing").getByRole("button", { name: "Edit" }).click();
  const edit = maya.getByRole("dialog", { name: "Edit Recruiter + Billing" });
  await edit.getByRole("checkbox", { name: "Change the plan and payment details" }).click();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(maya.getByText("Permission set updated")).toBeVisible();
  await daniel.goto("/employer/billing");
  await expect(daniel.getByText("You don't have access to this page")).toBeVisible();

  for (const p of [daniel, maya, priya]) await p.context().close();
});

test("five wrong passcodes lock protected areas for 15 minutes", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/team");
  await unlock(maya, DEMO_PASSCODES["Maya Chen"]);
  await editMember(maya, "Daniel Okafor", (d) => d.getByLabel("Permission set").selectOption({ label: "Recruiter + Billing" }));
  await maya.goto("/employer/team/permissions");
  await maya.getByTestId("permission-set-Recruiter + Billing").getByRole("button", { name: "Edit" }).click();
  const edit = maya.getByRole("dialog", { name: "Edit Recruiter + Billing" });
  await edit.getByRole("checkbox", { name: "Change the plan and payment details" }).click();
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(maya.getByText("Permission set updated")).toBeVisible();

  const daniel = await signInAs(browser, "Daniel Okafor");
  await daniel.goto("/employer/billing");
  for (let i = 0; i < 4; i++) {
    await daniel.getByLabel("Personal passcode").fill("9999");
    await daniel.getByRole("button", { name: "Unlock" }).click();
    await expect(daniel.getByText(`${4 - i} ${4 - i === 1 ? "try" : "tries"} left`, { exact: false })).toBeVisible();
  }
  await daniel.getByLabel("Personal passcode").fill("9999");
  await daniel.getByRole("button", { name: "Unlock" }).click();
  await expect(daniel.getByText(/Too many wrong passcodes/)).toBeVisible();
  await daniel.getByLabel("Personal passcode").fill(DEMO_PASSCODES["Daniel Okafor"]);
  await daniel.getByRole("button", { name: "Unlock" }).click();
  await expect(daniel.getByText(/Too many wrong passcodes/)).toBeVisible();
  await expect(daniel.getByRole("heading", { name: "Plans" })).toHaveCount(0);

  for (const p of [daniel, maya]) await p.context().close();
});

test("location-limited members only see jobs in their locations", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/team");
  await unlock(maya, DEMO_PASSCODES["Maya Chen"]);
  await editMember(maya, "Daniel Okafor", async (d) => {
    await d.getByLabel("Selected locations").check();
    await d.getByRole("checkbox", { name: "Melbourne" }).click();
  });
  await expect(maya.getByRole("row", { name: /Daniel Okafor/ })).toContainText("Melbourne");

  const daniel = await signInAs(browser, "Daniel Okafor");
  await daniel.goto("/employer/jobs");
  await expect(daniel.getByText("Store Manager — Chadstone").first()).toBeVisible();
  await expect(daniel.getByText("Retail Team Member — Pitt Street Flagship")).toHaveCount(0);
  const res = await daniel.goto("/employer/jobs/job_flagship");
  expect(res?.status()).toBe(404);

  for (const p of [daniel, maya]) await p.context().close();
});

test("a new Full access member gets a passcode when added and becomes an authorised representative", async ({ browser }) => {
  const maya = await signInAs(browser, "Maya Chen");
  await maya.goto("/employer/team");
  await unlock(maya, DEMO_PASSCODES["Maya Chen"]);
  await maya.getByRole("button", { name: "Add team member" }).click();
  const add = maya.getByRole("dialog", { name: "Add a team member" });
  const email = `ops+${Date.now()}@northwind.demo`;
  await add.getByLabel("Email").fill(email);
  await add.getByLabel("Phone").fill("+61 400 555 199");
  await add.getByLabel("Full legal name").fill("Jordan Lee Park");
  await add.getByLabel("Permission set").selectOption({ label: "Full access" });
  await expect(add.getByRole("switch")).toBeChecked();
  await expect(add.getByRole("switch")).toBeDisabled();
  await add.getByRole("button", { name: "Generate" }).click();
  await add.getByRole("button", { name: "Create invitation" }).click();
  const passcode = (await add.getByTestId("new-passcode").textContent())!.trim();
  expect(passcode).toMatch(/^\d{4}$/);
  const link = await add.locator("code").textContent();

  const context = await browser.newContext();
  const jordan = await context.newPage();
  await jordan.goto(new URL(link!).pathname);
  await jordan.getByLabel("Full name").fill("Jordan Park");
  await jordan.getByLabel("Password").fill("a-long-password-123");
  await jordan.getByRole("button", { name: "Create account and join" }).click();
  await jordan.waitForURL(/\/employer\/dashboard/);
  await jordan.goto("/employer/settings");
  await unlock(jordan, passcode);
  await expect(jordan.getByRole("list", { name: "Authorised representatives" })).toContainText("Jordan Lee Park");

  for (const p of [jordan, maya]) await p.context().close();
});
