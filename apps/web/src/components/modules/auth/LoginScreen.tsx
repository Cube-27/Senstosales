// The login page (SPEC-15 PR 1). The username is fixed (INV-80), "keep me logged in" is on by default as legacy,
// errors show as plain text in place (C8), and a successful login returns to the page the user asked for. The card
// sits at a fixed top offset so opening the forgotten-password panel only grows it downward (C8).
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { serverErrors } from "../../../lib/form-errors.ts";
import { safeReturn, sessionQuery } from "../../../lib/session.ts";
import { Button, Checkbox, FormField, Input, Label } from "../../common/index.ts";
import { FIRST_PASSWORD, RESET_PHRASE, USERNAME, useLogin, useResetDefaults } from "./useAuth.ts";

export function LoginScreen() {
  const [restored, setRestored] = useState(false);
  return (
    <div data-auth-screen="true" className="flex min-h-screen justify-center px-4 pt-[12vh] pb-10">
      <div className="h-fit w-full max-w-md rounded-md border border-border bg-surface p-8">
        <h1 className="role-page-title">Log in to SenstoSales</h1>
        <p className="mt-1 mb-6 role-page-subtitle">Type your password to start.</p>

        {restored && (
          <output className="block mb-4 rounded-md bg-success/10 p-3 text-success role-body-text">
            Your password is now <strong>{FIRST_PASSWORD}</strong>. Type it below to log in.
          </output>
        )}

        <LoginForm />
        <ForgottenPassword onRestored={() => setRestored(true)} />
      </div>
    </div>
  );
}

function LoginForm() {
  const navigate = useNavigate();
  const { redirect } = useSearch({ from: "/auth/login" });
  const { data: session } = useQuery(sessionQuery);
  const login = useLogin();
  const { register, control, handleSubmit, setError, formState } = useForm({
    defaultValues: { password: "", rememberMe: true },
  });

  const submit = handleSubmit(async (body) => {
    try {
      await login.mutateAsync(body);
    } catch (error) {
      const { fields, message } = serverErrors(error);
      setError("password", { message: fields["password"] ?? message });
      return;
    }
    await navigate({ href: safeReturn(redirect), replace: true });
  });

  return (
    <form className="flex flex-col gap-2" onSubmit={(e) => void submit(e)} noValidate>
      <FormField label="Username">
        <Input name="username" value={USERNAME} readOnly autoComplete="username" spellCheck={false} />
      </FormField>
      <FormField
        label="Password"
        error={formState.errors.password?.message}
        {...(session?.isDefaultPassword ? { help: `The first password is ${FIRST_PASSWORD}.` } : {})}
      >
        <Input type="password" autoFocus autoComplete="current-password" {...register("password")} />
      </FormField>
      <div className="flex items-center gap-2">
        <Controller
          control={control}
          name="rememberMe"
          render={({ field }) => (
            <Checkbox
              id="remember-me"
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
          )}
        />
        <Label htmlFor="remember-me" className="cursor-pointer">
          Keep me logged in on this computer
        </Label>
      </div>
      <Button type="submit" loading={formState.isSubmitting} className="mt-3">
        Log in
      </Button>
    </form>
  );
}

/** "Forgot your password?": the legacy reset to the default password with the confirmation phrase alone, so a
 * forgotten changed password is recovered here (INV-80, owner answer 19). Data is untouched. */
function ForgottenPassword({ onRestored }: { readonly onRestored: () => void }) {
  const [open, setOpen] = useState(false);
  const reset = useResetDefaults();
  const {
    register,
    handleSubmit,
    setError,
    reset: clear,
    formState,
  } = useForm({
    defaultValues: { confirmation: "" },
  });

  const submit = handleSubmit(async (body) => {
    try {
      await reset.mutateAsync(body);
    } catch (error) {
      const { fields, message } = serverErrors(error);
      setError("confirmation", { message: fields["confirmation"] ?? message });
      return;
    }
    clear();
    setOpen(false);
    onRestored();
  });

  return (
    <div className="mt-6 border-t border-border pt-4">
      <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        Forgot your password?
      </Button>

      {open && (
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => void submit(e)} noValidate>
          <p className="role-body-text-sm">
            Type <strong>{RESET_PHRASE}</strong> and press the button. Your password becomes{" "}
            <strong>{FIRST_PASSWORD}</strong>. Your orders, challans and invoices stay as they are.
          </p>
          <FormField label={`Type ${RESET_PHRASE}`} error={formState.errors.confirmation?.message}>
            <Input autoComplete="off" {...register("confirmation")} />
          </FormField>
          <Button type="submit" variant="outline" loading={formState.isSubmitting}>
            Use the first password
          </Button>
        </form>
      )}
    </div>
  );
}
