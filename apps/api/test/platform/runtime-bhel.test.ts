// SPEC-19 PR 4: the node runtime offers BHEL sync only with a scraper, and closes its sessions at app exit (INV-100).
// Synthetic values only (C1).
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GST_DEFAULTS } from "@senstosales/db";
import { createFakeScraper, type Scraper } from "@senstosales/scraper";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";

import { openRuntime } from "../../src/platform/node/runtime.ts";
import { memoryLogger } from "../helpers.ts";

const PROFILE = {
  name: "Example Supplier",
  gstin: null,
  address: null,
  state: null,
  stateCode: null,
  contact: null,
  email: null,
  bhelSupplierCode: "TEST-001",
  bankDetails: {},
  invoiceDefaults: {},
  ...GST_DEFAULTS,
};

let dataDir: string;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "senstosales-runtime-"));
});
afterEach(() => rm(dataDir, { recursive: true, force: true }));

/** A fake scraper that counts its closed sessions. */
function countingScraper() {
  const fake = createFakeScraper({ captchaPng: Uint8Array.of(1), captcha: "C", otp: "1", poPages: {}, srvPages: {} });
  const counts = { closed: 0 };
  const scraper: Scraper = {
    async openSession() {
      const session = await fake.openSession();
      return { ...session, close: async () => void (counts.closed += 1) };
    },
  };
  return { scraper, counts };
}

test("a damaged data file is explained, with where the copies are", async () => {
  await mkdir(join(dataDir, "db"), { recursive: true });
  await writeFile(join(dataDir, "db", "senstosales.db"), "not a database, but as long as one would be".repeat(200));
  const start = openRuntime({ dataDir, logger: memoryLogger() });
  await expect(start).rejects.toThrow("Your SenstoSales data file is damaged. Do not delete anything.");
  await expect(start).rejects.toThrow(join(dataDir, "backups"));
});

test("without a scraper, BHEL sync is not offered", async () => {
  const runtime = await openRuntime({ dataDir, logger: memoryLogger() });
  expect(runtime.services.bhel).toBeUndefined();
  await runtime.close();
});

test("with a scraper, the wizard opens sessions and app exit closes every one", async () => {
  const { scraper, counts } = countingScraper();
  const runtime = await openRuntime({ dataDir, logger: memoryLogger(), scraper });
  const { services } = runtime;
  await services.onboarding.complete(PROFILE);
  await services.secrets.set({ "bhel-username": "portal-user", "bhel-password": "portal-pass-synthetic" });

  await services.bhel!.start();
  await services.bhel!.start();
  await runtime.close();

  expect(counts.closed).toBe(2);
});
