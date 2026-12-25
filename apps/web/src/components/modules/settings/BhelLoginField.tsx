// The stored BHEL portal login in Settings (A-17, A-28, INV-81): the username, and the password only as saved or not,
// with Change and Clear. The password is typed once and sent; it is never shown or read back. The row keeps one height
// in every state (C8).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { serverErrors } from "../../../lib/form-errors.ts";
import { Button, Input, Label } from "../../common/index.ts";
import {
  bhelLoginBody,
  bhelLoginQuery,
  LOGIN_UNREAD,
  PASSWORD_KEPT,
  passwordStatus,
  useStoredBhelLogin,
} from "./bhel-login.ts";

const COLUMN = "flex w-full flex-col gap-1 sm:w-52";
const VALUE = "flex h-9 items-center role-body-text";

export function BhelLoginField() {
  const { data, isError, refetch } = useQuery(bhelLoginQuery);
  const { save, clear } = useStoredBhelLogin();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm({ defaultValues: { username: "", password: "" } });

  const saved = data?.passwordSaved ?? false;
  const show = (edit: boolean): void => {
    form.reset({ username: data?.username ?? "", password: "" });
    setError(null);
    setEditing(edit);
  };
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    try {
      await action();
      show(false);
    } catch (e) {
      setError(serverErrors(e).message);
    }
  };
  const submit = form.handleSubmit(async (typed) => {
    const next = bhelLoginBody(typed, saved);
    if ("error" in next) return setError(next.error);
    await run(() => save.mutateAsync(next.body));
  });

  return (
    <div className="mt-4 rounded-lg border border-border/70 bg-surface-sunken/40 p-4">
      <p className="mb-2 role-field-label">BHEL Portal Login</p>
      {editing ? (
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void submit(e)} noValidate>
          <div className={COLUMN}>
            <Label htmlFor="bhel-login-username">BHEL Username</Label>
            <div className="flex h-9 items-center">
              <Input id="bhel-login-username" autoComplete="off" autoFocus {...form.register("username")} />
            </div>
          </div>
          <div className={COLUMN}>
            <Label htmlFor="bhel-login-password">BHEL Password</Label>
            <div className="flex h-9 items-center">
              <Input
                id="bhel-login-password"
                type="password"
                autoComplete="new-password"
                placeholder={saved ? "Saved" : ""}
                aria-describedby="bhel-login-kept"
                {...form.register("password")}
              />
            </div>
          </div>
          <div className="flex h-9 items-center gap-2">
            <Button type="submit" size="sm" loading={save.isPending}>
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => show(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className={COLUMN}>
            <span className="role-field-label">BHEL Username</span>
            <span className={VALUE}>
              <span className="truncate" title={data?.username ?? undefined}>
                {data && (data.username ?? "Not set")}
              </span>
            </span>
          </div>
          <div className={COLUMN}>
            <span className="role-field-label">BHEL Password</span>
            <span className={VALUE}>{passwordStatus(data)}</span>
          </div>
          <div className="flex h-9 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!data || clear.isPending}
              onClick={() => show(true)}
            >
              Change
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!saved && !data?.username}
              loading={clear.isPending}
              onClick={() => void run(() => clear.mutateAsync())}
            >
              Clear
            </Button>
          </div>
        </div>
      )}
      {editing && saved && (
        <p id="bhel-login-kept" className="mt-1 role-helper-text">
          {PASSWORD_KEPT}
        </p>
      )}
      {isError && (
        <p role="alert" className="mt-1 flex items-center gap-2 text-error role-helper-text">
          {LOGIN_UNREAD}
          <Button type="button" variant="ghost" size="sm" onClick={() => void refetch()}>
            Try again
          </Button>
        </p>
      )}
      <p role="alert" className="mt-1 min-h-4 text-error role-helper-text">
        {error}
      </p>
    </div>
  );
}
