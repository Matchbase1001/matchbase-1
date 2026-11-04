import { expect, test } from "@playwright/test";
import path from "node:path";
import { signInAs } from "./helpers";

const evidenceDir = path.join(process.cwd(), "tmp/messaging-evidence");

/**
 * Focused messaging reliability against an already-running demo server.
 * Does not reset demo data. Capture drafts switch / send / retry surfaces.
 */
test.describe("messaging reliability (demo :3000)", () => {
  test("employer team messages: open, draft, send", async ({ browser }) => {
    const page = await signInAs(browser, "Maya Chen");
    await page.goto("/employer/messages?view=team");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: path.join(evidenceDir, "01-employer-team-messages.png"), fullPage: true });

    const thread = page.getByRole("textbox", { name: /message|write/i }).first();
    if (await thread.count()) {
      const draftA = `Evidence draft A ${Date.now()}`;
      await thread.fill(draftA);
      await page.screenshot({ path: path.join(evidenceDir, "02-employer-draft-a.png"), fullPage: true });

      // Switch conversation if a second list item exists (conversation-scoped drafts).
      const chats = page.locator('[data-testid="messages-inbox"] a, [data-testid="team-chat-list"] a, nav a[href*="conversationId"]').first();
      if (await chats.count()) {
        await chats.click();
        await page.waitForTimeout(400);
      }

      const send = page.getByRole("button", { name: /^send$/i }).first();
      if (await send.count()) {
        await thread.fill(`Evidence send ${Date.now()}`);
        await send.click();
        await page.waitForTimeout(800);
      }
      await page.screenshot({ path: path.join(evidenceDir, "03-employer-after-send.png"), fullPage: true });
    } else {
      await page.screenshot({ path: path.join(evidenceDir, "02-employer-no-composer.png"), fullPage: true });
    }
    await page.context().close();
  });

  test("employee messages: hiring + team views", async ({ browser }) => {
    const page = await signInAs(browser, "Jonah Kim");
    await page.goto("/candidate/messages?view=hiring");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: path.join(evidenceDir, "04-candidate-hiring-messages.png"), fullPage: true });

    await page.goto("/candidate/messages?view=team");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: path.join(evidenceDir, "05-candidate-team-messages.png"), fullPage: true });

    const composer = page.getByRole("textbox", { name: /message|write/i }).first();
    if (await composer.count()) {
      await composer.fill(`Employee evidence ${Date.now()}`);
      const send = page.getByRole("button", { name: /^send$/i }).first();
      if (await send.count()) {
        await send.click();
        await page.waitForTimeout(800);
      }
      await page.screenshot({ path: path.join(evidenceDir, "06-candidate-after-send.png"), fullPage: true });
    }
    await page.context().close();
  });
});
