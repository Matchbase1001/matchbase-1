import { expect, test } from "@playwright/test";

// The e2e server has no Google or Apple keys, so the buttons open the local
// stand-in. The real provider round trip (tokens, signatures) is covered by unit tests.

test("sign-in pages offer Google and Apple, falling back to the local stand-in without keys", async ({ page }) => {
  await page.goto("/login");
  const buttons = page.getByTestId("oauth-buttons");
  await expect(buttons.getByRole("link", { name: "Continue with Google" })).toBeVisible();
  await expect(buttons.getByRole("link", { name: "Continue with Apple" })).toBeVisible();
  await expect(page.getByTestId("oauth-standin-note")).toBeVisible();

  await buttons.getByRole("link", { name: "Continue with Google" }).click();
  await expect(page.getByText("Test stand-in · only on this computer")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/login\?oauth_error=cancelled/);
  await expect(page.getByTestId("oauth-error")).toHaveText(/Sign-in was cancelled/);

  await page.goto("/login?oauth_error=constructor");
  await expect(page.getByTestId("oauth-error")).toHaveText("We couldn't finish signing you in. Please try again.");
  expect((await page.request.get("/auth/github/start", { maxRedirects: 0 })).status()).toBe(404);

  await page.goto("/signup");
  await expect(page.getByTestId("oauth-buttons").getByRole("link", { name: "Sign up with Google" })).toBeVisible();
  await page.goto("/signup/complete");
  await expect(page).toHaveURL(/\/signup$/);

  // The employer site keeps people on the employer site.
  await page.goto("/employers/login");
  await page.getByTestId("oauth-buttons").getByRole("link", { name: "Continue with Apple" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/employers\/login\?oauth_error=cancelled/);
  await page.goto("/employers/signup/complete");
  await expect(page).toHaveURL(/\/employers\/signup$/);
});

test("Google with the same email as an existing account signs straight into it", async ({ page }) => {
  await page.goto("/employers/login");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await page.getByRole("button", { name: /Maya Chen/ }).click();
  await page.waitForURL(/\/employer\/dashboard/);
  await page.goto("/employer/account");
  await expect(page.getByTestId("sign-in-methods")).toContainText("Google");
  await expect(page.getByTestId("sign-in-methods")).toContainText("Email and password");
});

test("a new person signs up with Google on the job seeker site without typing their email or a password", async ({ page }) => {
  const email = `pat.google.${Date.now()}@example.com`;
  await page.goto("/signup");
  await page.getByRole("link", { name: "Sign up with Google" }).click();
  await page.locator("#si-name").fill("Pat Google");
  await page.locator("#si-email").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await page.waitForURL(/\/signup\/complete/);
  await expect(page).not.toHaveURL(/\/employers\//);
  await expect(page.getByText(`You're signed in with Google as ${email}`)).toBeVisible();
  await expect(page.locator("#name")).toHaveValue("Pat Google");
  await expect(page.locator("#email")).toHaveValue(email);
  await expect(page.locator("#organisation")).toHaveCount(0);
  await expect(page.locator("#password")).toHaveCount(0);
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Create free profile" }).click();
  await page.waitForURL(/\/candidate\/settings\/details/);
});

test("Apple on the employer site without a shared email or name: extra questions, ABN check, then a passcode without a password", async ({ page }) => {
  const email = `owner.apple.${Date.now()}@example.com`;
  await page.goto("/employers/signup");
  await page.getByRole("link", { name: "Sign up with Apple" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await page.waitForURL(/\/employers\/signup\/complete/);
  await expect(page.getByText("Apple didn't share your name.")).toBeVisible();
  const create = page.getByRole("button", { name: "Create employer account" });
  await expect(create).toBeDisabled();

  await page.locator("#name").fill("Avery Apple");
  await page.locator("#email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  const code = (await page.locator("[role=status] .font-mono").textContent())!.trim();
  await page.locator("#verificationCode").fill(code);

  await page.locator("#organisation").fill("Avery's Orchard");
  await page.locator("#abn").fill("84 000 000 083");
  await page.getByRole("button", { name: "Check ABN" }).click();
  const panel = page.getByTestId("abn-result");
  await expect(panel.getByRole("heading", { name: "We couldn't check your ABN just now" })).toBeVisible();
  await panel.getByRole("radio", { name: "Continue and ask for a manual review" }).check();
  await expect(page.locator("#verificationCode")).toHaveValue(code);
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await create.click();
  await page.waitForURL(/\/employer\/dashboard/);

  await page.goto("/employer/account");
  await expect(page.getByTestId("sign-in-methods")).toContainText("Apple");
  await expect(page.getByTestId("sign-in-methods")).not.toContainText("Email and password");
  await expect(page.locator("#pc-password")).toHaveCount(0);
  await page.locator("#pc-new").fill("4826");
  await page.locator("#pc-confirm").fill("4826");
  await page.getByRole("button", { name: "Create passcode" }).click();
  await expect(page.getByText("Passcode saved")).toBeVisible();
});

test("Google without a confirmed email connects to an existing account once the code proves the email", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Continue with Google" }).click();
  await page.locator("#si-name").fill("Sam R");
  await page.locator("#si-email").fill("sam.rivera@example.demo");
  await page.getByRole("checkbox", { name: /has confirmed this email/ }).uncheck();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await page.waitForURL(/\/signup\/complete/);
  await expect(page.locator("#email")).toHaveValue("sam.rivera@example.demo");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByTestId("oauth-link-existing")).toBeVisible();
  const code = (await page.locator("[role=status] .font-mono").textContent())!.trim();
  await page.locator("#verificationCode").fill(code);
  await page.getByRole("button", { name: "Connect Google and sign in" }).click();
  await page.waitForURL(/\/candidate\/dashboard/);
});
