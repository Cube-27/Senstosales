// First run (SPEC-15 PR 2, A-6, INV-78): with no supplier the app opens here. The supplier profile and the two GST
// rates, in the settings layout, create the supplier in one write; then the login.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { FormProvider, useForm } from "react-hook-form";

import { api } from "../../../lib/api.ts";
import { showServerErrors } from "../../../lib/form-errors.ts";
import { LOGIN, onboardingQuery } from "../../../lib/session.ts";
import { Button } from "../../common/index.ts";
import {
  EMPTY_ONBOARDING,
  SUPPLIER_SERVER_FIELDS,
  onboardingBody,
  type OnboardingFormInput,
  type OnboardingFormOutput,
  zOnboardingForm,
} from "../settings/profile.ts";
import { FormRootError, RateField, SupplierProfileFields } from "../settings/ProfileFields.tsx";

export function OnboardingScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = useForm<OnboardingFormInput, unknown, OnboardingFormOutput>({
    resolver: zodResolver(zOnboardingForm),
    defaultValues: EMPTY_ONBOARDING,
  });
  const complete = useMutation({
    mutationFn: (values: OnboardingFormOutput) => api.request("onboarding.complete", { body: onboardingBody(values) }),
    onSuccess: () => queryClient.setQueryData(onboardingQuery.queryKey, { required: false }),
  });

  const submit = form.handleSubmit(async (values) => {
    try {
      await complete.mutateAsync(values);
    } catch (error) {
      showServerErrors(form.setError, error, SUPPLIER_SERVER_FIELDS);
      return;
    }
    await navigate({ to: LOGIN, replace: true });
  });

  return (
    <div data-auth-screen="true" className="flex min-h-screen justify-center px-4 pt-[8vh] pb-10">
      <div className="h-fit w-full max-w-4xl rounded-md border border-border bg-surface p-8">
        <div className="mb-6">
          <h1 className="role-page-title">Welcome to SenstoSales</h1>
          <p className="mt-1 role-page-subtitle">
            Fill in your company once. You can leave a field empty and add it later in Settings.
          </p>
        </div>
        <FormProvider {...form}>
          <form onSubmit={(e) => void submit(e)} noValidate>
            <section aria-labelledby="onboarding-profile">
              <h2 id="onboarding-profile" className="role-section-title">
                Your company
              </h2>
              <p className="mb-4 role-helper-text">Printed on every challan and invoice.</p>
              <SupplierProfileFields />
            </section>
            <section aria-labelledby="onboarding-rates" className="mt-4 border-t border-border pt-4">
              <h2 id="onboarding-rates" className="role-section-title">
                GST rates
              </h2>
              <p className="mb-4 role-helper-text">Used on every new invoice.</p>
              <div className="grid max-w-xs grid-cols-2 gap-4">
                <RateField name="rates.cgstPct" label="CGST %" />
                <RateField name="rates.sgstPct" label="SGST %" />
              </div>
            </section>
            <div className="mt-4 flex items-center justify-end gap-3">
              <FormRootError className="flex-1" />
              <Button type="submit" loading={form.formState.isSubmitting}>
                Save and go on
              </Button>
            </div>
          </form>
        </FormProvider>
      </div>
    </div>
  );
}
