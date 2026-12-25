// SPEC-21 PR 3: Back up now and Bring back from Settings in web mode, without layout shift (C8). Bring back takes the
// copy Back up now just made, so the data and the session this worker's other specs use stay as they were.
import { expect, test } from "./fixtures.ts";
import { expectNoLayoutShift } from "./layout.ts";
import { signIn } from "./session.ts";

test("Back up now saves a manual copy, and Bring back restores it and reloads", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const openBackup = page.getByRole("button", { name: "Backup", exact: true });
  await openBackup.click();
  const panel = page.getByRole("region", { name: "Backup" });
  const status = panel.getByRole("status");
  const backUpNow = panel.getByRole("button", { name: "Back up now" });
  await expect(panel.getByRole("row")).not.toHaveCount(1);
  const fixed = {
    backUpNow,
    sections: page.getByRole("group", { name: "Settings sections" }),
    table: panel.getByRole("table"),
    pager: panel.locator("nav[aria-label=Pagination]"),
  };

  await expectNoLayoutShift(page, fixed, async () => {
    await backUpNow.click();
    await expect(status).toHaveText("Backup saved.");
  });
  // Its own file beside the daily copy, never in place of it.
  const copy = panel.getByRole("row").filter({ hasText: /manual-\d{8}T\d{6}Z\.db/ });
  await expect(copy).toHaveCount(1);
  await expect(copy).toContainText("Made by you");

  await copy.getByRole("button", { name: "Bring back" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(/Everything goes back to how it was in manual-\d{8}T\d{6}Z\.db\./);
  const reloaded = page.waitForEvent("load");
  await dialog.getByRole("button", { name: "Bring back" }).click();
  await reloaded;
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await openBackup.click();
  await expect(panel.getByRole("row").filter({ hasText: /safety-\d{8}T\d{6}Z\.db/ })).not.toHaveCount(0);
});
