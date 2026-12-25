// The Authentication card of the BHEL sync screen (SPEC-19 §2, A-28): the stored username and password, typed here or
// in Settings. Login saves what was typed, then opens the portal. The password shows only as saved (INV-81), and the
// message line is always there, so nothing moves (C8).
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";

import { serverErrors } from "../../../lib/form-errors.ts";
import { CheckCircle, Lock, Shield } from "../../../lib/icons.ts";
import { Button, Input, Label } from "../../common/index.ts";
import {
  bhelLoginBody,
  bhelLoginQuery,
  LOGIN_UNREAD,
  PASSWORD_KEPT,
  passwordStatus,
  useStoredBhelLogin,
} from "../settings/bhel-login.ts";
import { CARD, SectionTitle } from "./SyncCards.tsx";

export interface AuthCardProps {
  readonly authenticated: boolean;
  readonly connecting: boolean;
  readonly running: boolean;
  onLogin(): void;
  onLogout(): void;
}

/** What the user typed; an untouched username shows the stored one. */
interface Draft {
  readonly username: string | null;
  readonly password: string;
}

const UNTOUCHED: Draft = { username: null, password: "" };

export function AuthCard({ authenticated, connecting, running, onLogin, onLogout }: Readonly<AuthCardProps>) {
  const { data: stored, isPending, isError, refetch } = useQuery(bhelLoginQuery);
  const { save } = useStoredBhelLogin();
  const [draft, setDraft] = useState(UNTOUCHED);
  const [error, setError] = useState<string | null>(null);
  const username = draft.username ?? stored?.username ?? "";
  const busy = connecting || save.isPending;
  const locked = authenticated || busy;

  async function logIn(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (locked || isPending) return;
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
    <section aria-labelledby="bhel-auth" className={CARD}>
      <SectionTitle>
        <span id="bhel-auth">Authentication</span>
      </SectionTitle>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void logIn(e)} noValidate>
        <div className="flex w-40 flex-col gap-1">
          <Label htmlFor="bhel-username">Username</Label>
          <Input
            id="bhel-username"
            autoComplete="off"
            value={username}
            placeholder="Not set"
            disabled={locked}
            onChange={(e) => setDraft({ ...draft, username: e.target.value })}
          />
        </div>
        <div className="flex w-40 flex-col gap-1">
          <Label htmlFor="bhel-password">Password</Label>
          <Input
            id="bhel-password"
            type="password"
            autoComplete="new-password"
            value={draft.password}
            placeholder={passwordStatus(stored)}
            aria-describedby="bhel-login-note"
            disabled={locked}
            onChange={(e) => setDraft({ ...draft, password: e.target.value })}
          />
        </div>
        <Link to="/settings" className="flex h-8 items-center role-reference-link">
          Change in Settings
        </Link>
        <div className="flex-1" />
        {authenticated ? (
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full border border-success/20 bg-success/10 px-2.5 py-1 role-body-text-xs text-success">
              <CheckCircle className="size-3.5" aria-hidden />
              Authenticated
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={onLogout} disabled={running}>
              <Lock className="size-3.5" aria-hidden />
              Logout
            </Button>
          </div>
        ) : (
          <Button type="submit" size="sm" loading={busy} disabled={isPending}>
            <Shield className="size-3.5" aria-hidden />
            Login to BHEL
          </Button>
        )}
      </form>
      <div id="bhel-login-note" className="mt-2 flex h-5 items-center gap-2 role-helper-text">
        {stored?.passwordSaved && PASSWORD_KEPT}
        {isError && (
          <>
            {LOGIN_UNREAD}
            <Button type="button" variant="ghost" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </>
        )}
      </div>
      <p role="alert" className="mt-1 h-5 truncate role-helper-text text-error" title={error ?? undefined}>
        {error}
      </p>
    </section>
  );
}
