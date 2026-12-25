// The Secrets port over the `secret` table (ARCHITECTURE §10.2): the BHEL login, stored simply (A-17). A change is
// one batch with one audit row, which carries no value; no route returns the password (INV-81).
import { type Statement, WriteBatch } from "@senstosales/db";

import type { SecretName, Secrets } from "../ports/secrets.ts";
import * as repo from "../repositories/supplier.ts";
import { audit } from "./audit.ts";
import type { SupplierDeps } from "./index.ts";

export function createSecretsService({ db, clock, supplierId }: SupplierDeps): Secrets {
  async function write(action: "secret.set" | "secret.clear", statements: (id: string) => Statement[]): Promise<void> {
    const id = await supplierId.require();
    const batch = new WriteBatch(db);
    for (const statement of statements(id)) batch.add(statement);
    await batch.add(audit(db, clock.now(), { action, entityType: "secret", entityId: id })).commit();
  }

  return {
    async get(name: SecretName): Promise<string | null> {
      return repo.findSecret(db, await supplierId.require(), name);
    },

    set: (values) =>
      write("secret.set", (id) =>
        Object.entries(values).map(([name, value]) => repo.upsertSecret(db, id, name, value)),
      ),

    clear: (names) => write("secret.clear", (id) => names.map((name) => repo.deleteSecret(db, id, name))),
  };
}
