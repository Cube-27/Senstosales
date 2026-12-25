// The Secrets port (ARCHITECTURE §4.1): the BHEL portal login, stored simply (A-17). The password is never returned by
// the API or written to logs, audit values, exports or error bodies (INV-81).
export type SecretName = "bhel-username" | "bhel-password";

export interface Secrets {
  /** The stored value, or `null` when none is saved. */
  get(name: SecretName): Promise<string | null>;
  /** Saves the named values together; the others keep theirs. */
  set(values: Readonly<Partial<Record<SecretName, string>>>): Promise<void>;
  /** Clears the named values together. */
  clear(names: readonly SecretName[]): Promise<void>;
}
