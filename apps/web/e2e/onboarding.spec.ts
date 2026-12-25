// SPEC-15 PR 1 and 2 (§14.1): fresh data folder -> onboarding -> login -> dashboard; afterwards onboarding
// redirects away.
import { expect, test } from "./fixtures.ts";

test.use({ dataset: "fresh" });

test("first run: onboarding, then the login, then the dashboard", async ({ page }) => {
  await page.goto("/po");
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("Company name").fill("Example Works");
  await page.getByLabel("Email").fill("accounts@example.com");
  await page.getByRole("button", { name: "Save and go on" }).click();

  await expect(page).toHaveURL(/\/auth\/login/);
  await page.getByLabel("Password").fill("admin");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  const home = page.getByRole("link", { name: "Home", exact: true });
  await expect(home).toHaveAttribute("aria-current", "page");

  await page.goto("/onboarding");
  await expect(home).toHaveAttribute("aria-current", "page");
  expect(new URL(page.url()).pathname).toBe("/");
});
