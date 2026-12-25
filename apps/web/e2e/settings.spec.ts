// SPEC-15 PR 1 and 3: login and logout, INV-72 on the settings page, the BHEL password status (INV-81), password
// change ending other sessions (INV-80), and no layout shift on section toggles or validation errors (C8).
import { expect, test } from "./fixtures.ts";
import { expectNoLayoutShift } from "./layout.ts";
import { signIn } from "./session.ts";

test("signed out, a page goes to the login and back after logging in; Log out ends the session", async ({ page }) => {
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/auth\/login\?redirect=%2Fsettings$/);
  await page.getByLabel("Password").fill("admin");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/auth\/login/);
});

test("Save is enabled by a change, says why when disabled, saves and persists", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await expect(page.locator("#save-reason")).toHaveText("No changes to save");
  await page.getByLabel("Phone", { exact: true }).fill("Example Phone");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator("#save-reason")).toHaveText("No changes to save");
  await page.reload();
  await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("Example Phone");
});

test("leaving with unsaved changes asks first", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  await page.getByLabel("Email", { exact: true }).fill("changed@example.com");
  await page.getByRole("link", { name: "Home", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Leave without saving?" })).toBeVisible();
  await dialog.getByRole("button", { name: "Stay here" }).click();
  await expect(page).toHaveURL(/\/settings$/);
});

test("section toggles and validation errors move neither Save nor the section switch", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings");
  const sections = page.getByRole("group", { name: "Settings sections" });
  const fixed = { sections, header: page.getByRole("heading", { name: "Settings", exact: true }) };
  // Save shows only where it saves something; its place is kept in the other sections.
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeVisible();
  for (const name of ["BHEL login", "Buyers", "Backup", "Password", "Your company"]) {
    await expectNoLayoutShift(page, fixed, () => sections.getByRole("button", { name }).click());
  }
  await expectNoLayoutShift(page, { ...fixed, save }, () =>
    sections.getByRole("button", { name: "Tax and defaults" }).click(),
  );
  const cgst = page.getByLabel("CGST %");
  await expectNoLayoutShift(page, { ...fixed, save, cgst, sgst: page.getByLabel("SGST %") }, async () => {
    await cgst.fill("nine");
    await expect(page.getByText("Type a number, like 9 or 2.5")).toBeVisible();
  });
});

test("the BHEL password shows only as saved and never comes back to the page", async ({ page }) => {
  const secret = "portal-secret-e2e";
  const bodies: Array<Promise<string>> = [];
  page.on("response", (res) => {
    if (res.url().includes("/api/")) bodies.push(res.text().catch(() => ""));
  });
  await signIn(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "BHEL login", exact: true }).click();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByLabel("BHEL username").fill("portal-user");
  await page.getByLabel("BHEL password").fill(secret);
  await page.getByLabel("BHEL password").press("Enter");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "BHEL login", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  expect(await page.content()).not.toContain(secret);
  expect((await Promise.all(bodies)).filter((body) => body.includes(secret))).toEqual([]);
});

test("changing the password ends the other sessions", async ({ page, browser, server }) => {
  const other = await browser.newContext({ baseURL: server.url });
  const otherPage = await other.newPage();
  await signIn(otherPage);
  await signIn(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Password", exact: true }).click();
  await page.getByLabel("Password you use now").fill("admin");
  await page.getByLabel("New password", { exact: true }).fill("changed");
  await page.getByLabel("New password again").fill("changed");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/auth\/login/);
  expect(await (await otherPage.request.get("/api/auth/session")).json()).toMatchObject({ authenticated: false });
  await other.close();
  // Put the default back for the specs that sign in with it.
  const reset = await page.request.post("/api/auth/reset-defaults", {
    data: { confirmation: "RESET TO DEFAULTS" },
  });
  expect(reset.ok()).toBe(true);
});
