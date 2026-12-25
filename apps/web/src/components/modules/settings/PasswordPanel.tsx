// The password of this app (INV-80): a note while the first password is in use, change password, and going back to the
// first password (the confirmation phrase only, owner answer 19), each with its own button. Both end every session, so
// both return to the login. No length or complexity rule (C11).
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { FormProvider, useForm } from "react-hook-form";
import { z } from "zod";

import { showServerErrors } from "../../../lib/form-errors.ts";
import { LOGIN, sessionQuery } from "../../../lib/session.ts";
import { Button, useToast } from "../../common/index.ts";
import { FIRST_PASSWORD, RESET_PHRASE, useChangePassword, useResetDefaults } from "../auth/useAuth.ts";
import { FormRootError, TextField } from "./ProfileFields.tsx";

const zChangePassword = z
  .object({
    currentPassword: z.string().min(1, "Type the password you use now."),
    newPassword: z.string().min(1, "Type a new password."),
    confirmPassword: z.string(),
  })
  .refine((b) => b.newPassword === b.confirmPassword, {
    path: ["confirmPassword"],
    message: "The two new passwords are not the same.",
  });

const FORM = "flex flex-col items-start rounded-md border border-border p-4";

export function PasswordPanel() {
  const { data: session } = useQuery(sessionQuery);
  return (
    <>
      {session?.isDefaultPassword && (
        <p role="note" className="mb-4 rounded-md bg-warning/10 p-3 text-warning role-body-text-sm">
          Your password is still the first one, <strong>{FIRST_PASSWORD}</strong>. Change it when you like.
        </p>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChangePasswordForm />
        <FirstPasswordForm />
      </div>
    </>
  );
}

/** After a password change or reset every session has ended: go to the login. */
function useBackToLogin() {
  const navigate = useNavigate();
  return () => navigate({ to: LOGIN, replace: true });
}

function ChangePasswordForm() {
  const change = useChangePassword();
  const toLogin = useBackToLogin();
  const { toast } = useToast();
  const form = useForm({
    resolver: zodResolver(zChangePassword),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const submit = form.handleSubmit(async (body) => {
    try {
      await change.mutateAsync(body);
    } catch (error) {
      showServerErrors(form.setError, error, {
        currentPassword: "currentPassword",
        confirmPassword: "confirmPassword",
      });
      return;
    }
    toast("Password changed", "Log in with the new password.", "success");
    await toLogin();
  });
  return (
    <FormProvider {...form}>
      <form className={FORM} onSubmit={(e) => void submit(e)} noValidate>
        <h3 className="mb-3 role-section-title">Change your password</h3>
        <TextField name="currentPassword" label="Password you use now" type="password" />
        <TextField name="newPassword" label="New password" type="password" />
        <TextField name="confirmPassword" label="New password again" type="password" />
        <FormRootError />
        <Button type="submit" className="mt-1" loading={form.formState.isSubmitting}>
          Change password
        </Button>
      </form>
    </FormProvider>
  );
}

function FirstPasswordForm() {
  const reset = useResetDefaults();
  const toLogin = useBackToLogin();
  const { toast } = useToast();
  const form = useForm({ defaultValues: { confirmation: "" } });
  const submit = form.handleSubmit(async (body) => {
    try {
      await reset.mutateAsync(body);
    } catch (error) {
      showServerErrors(form.setError, error, { confirmation: "confirmation" });
      return;
    }
    toast("Password changed", `Your password is ${FIRST_PASSWORD} again.`, "success");
    await toLogin();
  });
  return (
    <FormProvider {...form}>
      <form className={FORM} onSubmit={(e) => void submit(e)} noValidate>
        <h3 className="mb-1 role-section-title">Go back to the first password</h3>
        <p className="mb-3 role-helper-text">
          Your password becomes <strong>{FIRST_PASSWORD}</strong> again. Your orders, challans and invoices stay as they
          are. To go on, type <strong>{RESET_PHRASE}</strong>.
        </p>
        <TextField name="confirmation" label={`Type ${RESET_PHRASE}`} />
        <FormRootError />
        <Button type="submit" variant="outline" className="mt-1" loading={form.formState.isSubmitting}>
          Use the first password
        </Button>
      </form>
    </FormProvider>
  );
}
