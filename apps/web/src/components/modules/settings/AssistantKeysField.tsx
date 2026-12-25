// The assistant's keys in Settings (A-30, INV-81): each only as saved or not, with Change and Delete. A key is typed once and
// sent; it is never shown or read back.
import { routes } from "@senstosales/schemas";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { api, apiQuery } from "../../../lib/api.ts";
import { serverErrors } from "../../../lib/form-errors.ts";
import { Button, FormField, Input } from "../../common/index.ts";

const statusQuery = apiQuery("assistant.status");

const KEYS = [
  { name: "claudeKey", saved: "claudeKeySaved", label: "Claude key", help: "Answers your questions." },
  { name: "groqKey", saved: "groqKeySaved", label: "Groq key", help: "Turns your voice into text." },
] as const;

const COLUMN = "w-72 max-w-full";
const NOT_READ = "The saved keys could not be read. Try again.";

/** Why a typed key cannot be right, or `true`; an empty box keeps the saved key. */
const keyProblem = (name: (typeof KEYS)[number]["name"], typed: string): string | true =>
  typed.trim() === "" ||
  (routes["assistant.setKeys"].body.shape[name].safeParse(typed).error?.issues[0]?.message ?? true);

export function AssistantKeysField() {
  const queryClient = useQueryClient();
  const { data, isError, refetch } = useQuery(statusQuery);
  const [editing, setEditing] = useState(false);
  const { register, handleSubmit, reset, formState } = useForm({ defaultValues: { claudeKey: "", groqKey: "" } });
  const store = (status: NonNullable<typeof data>): void => {
    queryClient.setQueryData(statusQuery.queryKey, status);
    reset();
    setEditing(false);
  };
  const save = useMutation({
    mutationFn: (typed: { claudeKey: string; groqKey: string }) => {
      // An empty box keeps the saved key.
      const body = {
        ...(typed.claudeKey.trim() !== "" && { claudeKey: typed.claudeKey }),
        ...(typed.groqKey.trim() !== "" && { groqKey: typed.groqKey }),
      };
      return api.request("assistant.setKeys", { body });
    },
    onSuccess: store,
  });
  const clear = useMutation({ mutationFn: () => api.request("assistant.clearKeys"), onSuccess: store });
  const problem = save.error ?? clear.error;
  const notRead = data === undefined && isError;
  const unread = notRead ? NOT_READ : null;

  return (
    <form onSubmit={(e) => void handleSubmit((typed) => save.mutate(typed))(e)} noValidate>
      <div className="flex flex-wrap gap-4">
        {KEYS.map(({ name, saved, label, help }, at) => {
          const status = data && (data[saved] ? "Saved" : "Not saved");
          return editing ? (
            <FormField
              key={name}
              label={label}
              help={data?.[saved] ? "Saved. Leave this empty to keep it." : help}
              error={formState.errors[name]?.message}
              className={COLUMN}
            >
              <Input
                type="password"
                autoComplete="off"
                autoFocus={at === 0}
                {...register(name, { validate: (typed) => keyProblem(name, typed) })}
              />
            </FormField>
          ) : (
            <div key={name} className={COLUMN}>
              <span className="mb-1.5 block role-field-label">{label}</span>
              <span className="flex min-h-9 items-center role-field-value">{status}</span>
              <span className="role-helper-text">{help}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {editing ? (
          <>
            <Button key="save" type="submit" loading={save.isPending}>
              Save keys
            </Button>
            <Button
              key="cancel"
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => {
                reset();
                save.reset();
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <Button
              key="change"
              type="button"
              variant="outline"
              disabled={!data && !notRead}
              onClick={() => (notRead ? void refetch() : setEditing(true))}
            >
              {notRead ? "Try again" : "Change"}
            </Button>
            <Button
              key="delete"
              type="button"
              variant="ghost"
              disabled={!data?.claudeKeySaved && !data?.groqKeySaved}
              loading={clear.isPending}
              onClick={() => clear.mutate()}
            >
              Delete
            </Button>
          </>
        )}
      </div>
      <p role="alert" className="mt-2 min-h-5 text-error role-body-text-sm">
        {problem ? serverErrors(problem).message : unread}
      </p>
    </form>
  );
}
