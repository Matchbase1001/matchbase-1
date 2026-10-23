import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("employer resume dialog previews PDF and serves the file", async ({ browser }) => {
  const page = await signInAs(browser, "Andy Kang");
  await page.goto("/employer/candidates/app_3ab1b5dcc7cf4c61");
  await page.getByRole("button", { name: "Resume" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const iframe = dialog.locator("iframe[title*=\"resume\" i]");
  await expect(iframe).toBeVisible({ timeout: 15_000 });
  const src = await iframe.getAttribute("src");
  expect(src).toMatch(/^blob:/);

  const open = dialog.getByRole("button", { name: /Open in new tab/i });
  await expect(open).toBeEnabled();

  // Auth'd file route still returns a real PDF for download / fallback.
  const res = await page.request.get("/employer/candidates/app_3ab1b5dcc7cf4c61/resume");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("pdf");
  expect(res.headers()["content-disposition"]).toMatch(/inline/i);
  const buf = Buffer.from(await res.body());
  expect(buf.slice(0, 4).toString()).toBe("%PDF");
  await page.context().close();
});
