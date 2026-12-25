// The stored BHEL login in Settings (A-17, A-28, INV-81): the username, and the password only as saved or not, with
// Change and Delete. The password is typed once and sent; it is never shown or read back.
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useForm } from "react-hook-form";

import { serverErrors } from "../../../lib/form-errors.ts";
import { Button, FormField, Input } from "../../common/index.ts";
import {
  type BhelLogin,
  bhelLoginBody,
  bhelLoginQuery,
  LOGIN_NOT_READ,
  passwordHelp,
  passwordStatus,
  useStoredBhelLogin,
} from "./bhel-login.ts";

const COLUMN = "w-60 max-w-full";

export function BhelLoginField() {
  const { data, isError, refetch } = useQuery(bhelLoginQuery);
  const { save, clear } = useStoredBhelLogin();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notRead = data === undefined && isError;

  const show = (edit: boolean): void => {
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

  return (
    <div>
      {editing && data ? (
        <LoginForm
          stored={data}
          saving={save.isPending}
          onSubmit={(typed) => {
            const next = bhelLoginBody(typed, data.passwordSaved);
            if ("error" in next) setError(next.error);
            else void run(() => save.mutateAsync(next.body));
          }}
          onCancel={() => show(false)}
        />
      ) : (
        <div className="flex flex-wrap items-end gap-4">
          <Value label="BHEL username">{data && (data.username ?? "Not set")}</Value>
          <Value label="BHEL password">{passwordStatus(data)}</Value>
          <div className="flex min-h-9 flex-wrap items-center gap-2">
            {notRead ? (
              <Button type="button" variant="outline" onClick={() => void refetch()}>
                Try again
              </Button>
            ) : (
              <>
                {/* Not while Delete runs: its end closes the form. */}
                <Button type="button" variant="outline" disabled={!data || clear.isPending} onClick={() => show(true)}>
                  Change
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={!data?.passwordSaved && !data?.username}
                  loading={clear.isPending}
                  onClick={() => void run(() => clear.mutateAsync())}
                >
                  Delete
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      <p role="alert" className="mt-2 min-h-5 text-error role-body-text-sm">
        {error ?? (notRead ? LOGIN_NOT_READ : null)}
      </p>
    </div>
  );
}

function Value({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className={COLUMN}>
      <span className="mb-1.5 block role-field-label">{label}</span>
      <span className="flex min-h-9 items-center role-field-value">
        <span className="min-w-0 break-words">{children}</span>
      </span>
    </div>
  );
}

function LoginForm(
  props: Readonly<{
    stored: BhelLogin;
    saving: boolean;
    onSubmit(typed: { username: string; password: string }): void;
    onCancel(): void;
  }>,
) {
  const { register, handleSubmit } = useForm({
    defaultValues: { username: props.stored.username ?? "", password: "" },
  });
  return (
    <form onSubmit={(e) => void handleSubmit(props.onSubmit)(e)} noValidate>
      <div className="flex flex-wrap gap-4">
        <FormField label="BHEL username" className={COLUMN}>
          <Input autoComplete="off" autoFocus {...register("username")} />
        </FormField>
        <FormField label="BHEL password" help={passwordHelp(props.stored)} className={COLUMN}>
          <Input type="password" autoComplete="new-password" {...register("password")} />
        </FormField>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="submit" loading={props.saving}>
          Save BHEL login
        </Button>
        <Button type="button" variant="outline" disabled={props.saving} onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
