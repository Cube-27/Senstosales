// SPEC-19 PR 5: captcha → OTP → progress → summary over the fake scraper the e2e API runs (apps/api/test/e2e-server.ts),
// with no layout shift between the steps or when the run ends (SPEC-19 §7, C8).
import { expect, test } from "./fixtures.ts";
import { expectNoLayoutShift } from "./layout.ts";
import { signIn } from "./session.ts";

test.use({ dataset: "bhel-sync" });

test("captcha, OTP, Get orders: the run shows its progress and result and brings in the orders", async ({ page }) => {
  await signIn(page);
  await page.goto("/po/ingest-bhel");
  const login = page.getByRole("button", { name: "Log in to BHEL" });
  const steps = page.getByRole("list", { name: "Steps" });
  const saved = page.getByRole("region", { name: "Already saved the BHEL pages?" });
  await expectNoLayoutShift(page, { login, steps, saved }, async () => {
    await login.click();
    await expect(page.getByRole("region", { name: "Log in to BHEL" }).getByRole("alert")).toHaveText(
      "Enter the BHEL username.",
    );
  });
  await page.getByLabel("BHEL username").fill("portal-user");
  await page.getByLabel("BHEL password").fill("portal-pass-e2e");
  await expectNoLayoutShift(page, { steps, saved }, async () => {
    await login.click();
    await expect(page.getByLabel("Code in the picture")).toBeVisible();
  });

  const codes = page.getByRole("region", { name: "Type the codes" });
  const box = { steps, saved, cancel: codes.getByRole("button", { name: "Cancel" }) };
  await expectNoLayoutShift(page, box, async () => {
    await codes.getByLabel("Code in the picture").fill("WRONG");
    await codes.getByRole("button", { name: "Send code" }).click();
    await expect(codes.getByRole("alert")).not.toBeEmpty();
  });
  await expectNoLayoutShift(page, box, async () => {
    await codes.getByLabel("Code in the picture").fill("AB12C");
    await codes.getByRole("button", { name: "Send code" }).click();
    await expect(codes.getByLabel("OTP from your email")).toBeVisible();
  });
  await codes.getByLabel("OTP from your email").fill("123456");
  await codes.getByRole("button", { name: "Finish login" }).click();

  await page.getByLabel("How many orders").fill("3");
  await expectNoLayoutShift(page, { steps, saved }, async () => {
    await page.getByRole("button", { name: "Get orders" }).click();
    await expect(page.getByRole("heading", { name: "Finished" })).toBeVisible({ timeout: 30_000 });
  });
  await expect(page.getByRole("progressbar", { name: "Progress" })).toHaveAttribute("aria-valuenow", "100");
  // 4500003 is listed but its page cannot be fetched: it fails alone, the other two come in.
  await expect(page.getByText("2 orders saved, 1 could not be read")).toBeVisible();
  await expect(page.getByRole("list", { name: "Not added" })).toContainText("4500003");
  await expect(page.getByRole("button", { name: "Get more from BHEL" })).toBeVisible();

  await page.getByRole("link", { name: "See orders" }).click();
  await expect(page.getByRole("link", { name: "4500001", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "4500002", exact: true })).toBeVisible();
});
