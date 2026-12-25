// SPEC-16 end to end: folder import of synthetic PO and SRV pages, then the PO and SRV screens over what it stored.
// The tests share one API (worker scope) and run in order: the import loads the data the later tests read.
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures.ts";
import { expectNoLayoutShift } from "./layout.ts";

const FIXTURES = resolve(dirname(fileURLToPath(import.meta.url)), "../../../packages/parsers/fixtures");

/** A temp folder holding copies of the named parser fixtures (synthetic BHEL pages). */
async function folder(kind: "po" | "srv", names: readonly string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), `sensto-e2e-${kind}-`));
  await Promise.all(names.map((name) => copyFile(join(FIXTURES, kind, name), join(dir, name))));
  return dir;
}

async function chooseFolder(page: Page, button: string, dir: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await chooser).setFiles(dir);
}

/** Item 10's row in one of the order page's tables. */
const itemRow = (page: Page, table = "Items") =>
  page
    .getByRole("region", { name: table, exact: true })
    .getByRole("row")
    .filter({ has: page.locator("td:first-child", { hasText: /^10$/ }) });

// The onboarded dataset keeps the default password; the session cookie lands in the page's context.
test.beforeEach(async ({ page }) => {
  const res = await page.request.post("/api/auth/login", { data: { password: "admin", rememberMe: false } });
  expect(res.ok()).toBe(true);
});

test("imports a PO folder, then an SRV folder, with progress and a summary in one footprint", async ({ page }) => {
  const poDir = await folder("po", ["era1-single-item.html", "era2-multi-item.html"]);
  const srvDir = await folder("srv", ["layout-a-single.html", "multi-item.html"]);
  try {
    await page.goto("/po");
    await page.getByRole("button", { name: "Add files", exact: true }).click();
    await page.getByRole("button", { name: "Choose folders" }).click();
    const dialog = page.getByRole("dialog", { name: "Add files from folders" });
    const po = dialog.getByRole("region", { name: "Orders folder" });
    const srv = dialog.getByRole("region", { name: "Store receipts folder" });
    await expectNoLayoutShift(page, { po, srv }, async () => {
      await chooseFolder(page, "Choose orders folder", poDir);
      await expect(po.getByText("2 files added")).toBeVisible({ timeout: 30_000 });
    });
    await expect(po.getByText("2 of 2")).toBeVisible();
    await chooseFolder(page, "Choose store receipts folder", srvDir);
    await expect(srv.getByText("2 files added")).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("link", { name: "4100000101", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "4100000102", exact: true })).toBeVisible();
  } finally {
    await Promise.all([rm(poDir, { recursive: true }), rm(srvDir, { recursive: true })]);
  }
});

test("the PO list's status filter moves nothing, and a PO opens with its items", async ({ page }) => {
  await page.goto("/po");
  const table = page.locator("table").first();
  await expect(page.getByRole("link", { name: "4100000101", exact: true })).toBeVisible();
  await expectNoLayoutShift(page, { table, toolbar: page.getByRole("button", { name: "Filters", exact: true }) }, () =>
    page.getByRole("button", { name: "Pending", exact: true }).click(),
  );
  await page.getByRole("button", { name: "Pending", exact: true }).click();
  await page.getByRole("link", { name: "4100000102", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/4100000102/);
  await expect(itemRow(page)).toBeVisible();
});

test("a quantity sent without a challan changes Sent and Left to send and is there after a reload", async ({
  page,
}) => {
  await page.goto("/po");
  await page.getByRole("link", { name: "4100000102", exact: true }).click();
  const row = itemRow(page);
  const cells = async () => (await row.getByRole("cell").allInnerTexts()).map((t) => t.trim());
  // Reading an unloaded page gives no cells, and everything after would be compared with nothing.
  await expect(row).toBeVisible();
  const before = await cells();
  await row.getByRole("button", { name: "Change sent quantity of item 10" }).click();
  await page.getByLabel("Sent without a challan").fill("1");
  await page.getByLabel("Note").fill("Sent before the portal");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(cells).not.toEqual(before);
  await page.reload();
  const button = row.getByRole("button", { name: "Change sent quantity of item 10" });
  await expect(button).toHaveAttribute("title", "1 sent without a challan: Sent before the portal");
  // Item, material and Ordered stay; Sent and Left to send moved.
  const after = await cells();
  expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
  expect([after[3], after[4]]).not.toEqual([before[3], before[4]]);
});

test("creates a GEMC PO by hand from the GST-inclusive rate and shows the stored net (INV-20)", async ({ page }) => {
  await page.goto("/po/create");
  await page.getByLabel("PO No.", { exact: true }).fill("4100000901");
  await page.getByLabel("GEMC No", { exact: true }).fill("GEMC-E2E-1");
  await page.getByLabel("Description of item 10").fill("Synthetic flange");
  await page.getByLabel("Material code of item 10").fill("SYN900010");
  await page.getByLabel("Unit of item 10").fill("NOS");
  await page.getByLabel("Quantity of item 10").fill("4");
  await page.getByLabel("Rate of item 10").fill("118");
  await page.getByRole("button", { name: "Save order" }).click();
  await expect(page).toHaveURL(/\/po\/[0-9A-Z]{26}$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/4100000901/);
  // 18% GST (the onboarded 9% + 9%) taken out of 118.
  const row = itemRow(page, "Rates and due dates");
  await expect(row.getByRole("cell", { name: /^100(\.0+)?$/ })).toBeVisible();
});

test("lists SRVs flat and by PO, opens one, and deletes it", async ({ page }) => {
  await page.goto("/srv");
  await expect(page.getByRole("link", { name: "5000101", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "By order" }).click();
  await expect(page.getByRole("columnheader", { name: "Last receipt" })).toBeVisible();
  await page.getByRole("button", { name: "All receipts" }).click();
  await page.getByRole("link", { name: "5000101", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Store receipt 5000101");
  await expect(page.getByRole("region", { name: "Receipt details" })).toBeVisible();
  await page.getByRole("button", { name: "Delete store receipt" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/srv$/);
  await expect(page.getByRole("link", { name: "5000101", exact: true })).toHaveCount(0);
});
