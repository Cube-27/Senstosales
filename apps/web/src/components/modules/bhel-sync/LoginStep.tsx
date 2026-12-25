// Step 1 of getting pages from BHEL (SPEC-19 §2, A-28): the stored username and password, typed here or in Settings.
// Log in saves what was typed, then opens the BHEL website. The password shows only as saved (INV-81), and the message
// line is always there, so nothing moves (C8).
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";

import { serverErrors } from "../../../lib/form-errors.ts";
import { Button, FormField, Input } from "../../common/index.ts";
import {
  bhelLoginBody,
  bhelLoginQuery,
  LOGIN_NOT_READ,
  passwordHelp,
  passwordStatus,
  useStoredBhelLogin,
} from "../settings/bhel-login.ts";

export interface LoginStepProps {
  /** Why the last login did not work, or null. */
  readonly failure: string | null;
  onLogin(): void;
}

/** What the user typed; an untouched username shows the stored one. */
interface Draft {
  readonly username: string | null;
  readonly password: string;
}

const UNTOUCHED: Draft = { username: null, password: "" };

export function LoginStep({ failure, onLogin }: Readonly<LoginStepProps>) {
  const { data: stored, isError, refetch } = useQuery(bhelLoginQuery);
  const notRead = stored === undefined && isError;
  const loading = stored === undefined && !isError;
  const { save } = useStoredBhelLogin();
  const [draft, setDraft] = useState(UNTOUCHED);
  const [error, setError] = useState<string | null>(null);
  const username = draft.username ?? stored?.username ?? "";
  const busy = save.isPending;

  function readAgain(): void {
    setError(null);
    void refetch();
  }

  async function logIn(event: FormEvent): Promise<void> {
    event.preventDefault();
    // Until the stored login is known, there is no telling whether anything is missing.
    if (busy || loading) return;
    setError(null);
    if (draft !== UNTOUCHED || !(stored?.username && stored.passwordSaved)) {
      const next = bhelLoginBody({ username, password: draft.password }, stored?.passwordSaved ?? false);
      if ("error" in next) return setError(next.error);
      try {
        await save.mutateAsync(next.body);
      } catch (e) {
        return setError(serverErrors(e).message);
      }
      setDraft(UNTOUCHED);
    }
    onLogin();
  }

  return (
    <form className="flex max-w-md flex-col" onSubmit={(e) => void logIn(e)} noValidate>
      <FormField label="BHEL username">
        <Input
          autoComplete="off"
          value={username}
          placeholder="Not set"
          disabled={busy}
          onChange={(e) => setDraft({ ...draft, username: e.target.value })}
        />
      </FormField>
      <FormField label="BHEL password" help={passwordHelp(stored)}>
        <Input
          type="password"
          autoComplete="new-password"
          value={draft.password}
          placeholder={passwordStatus(stored)}
          disabled={busy}
          onChange={(e) => setDraft({ ...draft, password: e.target.value })}
        />
      </FormField>
      <p role="alert" className="mt-2 min-h-10 role-body-text-sm text-error">
        {error ?? failure ?? (notRead ? LOGIN_NOT_READ : null)}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" loading={busy} disabled={loading}>
          Log in to BHEL
        </Button>
        {notRead && (
          <Button type="button" variant="outline" onClick={readAgain}>
            Try again
          </Button>
        )}
        <Link to="/settings" className="role-reference-link">
          Change in Settings
        </Link>
      </div>
    </form>
  );
}
