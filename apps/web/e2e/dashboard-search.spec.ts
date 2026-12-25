// SPEC-15 PR 4 and 5: Home's waiting work, figures and period switch, and the search dialog keeping its size while
// results load and its panels open (C8).
import { expect, test } from "./fixtures.ts";
import { expectNoLayoutShift } from "./layout.ts";
import { signIn } from "./session.ts";

test("Home shows the figures and switching the period moves nothing", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  const summary = page.getByRole("region", { name: "Page summary" });
  for (const label of ["Value of orders", "Invoiced", "Left to send", "Average time, order to receipt"]) {
    await expect(summary.getByText(label, { exact: true })).toBeVisible();
  }
  const around = {
    summary,
    work: page.getByRole("region", { name: "Work waiting for you" }),
    recent: page.getByRole("region", { name: "Recent documents" }),
    progress: page.getByRole("region", { name: "From order to invoice" }),
  };
  await expectNoLayoutShift(page, around, async () => {
    await page.getByRole("button", { name: "All time", exact: true }).click();
    await expect(page.getByRole("button", { name: "All time" })).toHaveAttribute("aria-pressed", "true");
  });
});

test("the search dialog keeps its size while searching and when its panels open", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await page.getByRole("button", { name: /Search any number or name/ }).click();
  const dialog = page.getByRole("dialog", { name: "Search" });
  await expect(dialog.getByText("Type a number, a material code or a name.")).toBeVisible();
  const frame = { dialog, box: dialog.getByRole("textbox", { name: "What to find" }) };
  await expectNoLayoutShift(page, frame, async () => {
    await frame.box.fill("4500");
    await expect(dialog.getByText(/^Nothing found/)).toBeVisible();
  });
  await expectNoLayoutShift(page, frame, () => dialog.getByRole("button", { name: "Filters", exact: true }).click());
  await expectNoLayoutShift(page, frame, () => dialog.getByRole("button", { name: "Saved filters" }).click());
});
