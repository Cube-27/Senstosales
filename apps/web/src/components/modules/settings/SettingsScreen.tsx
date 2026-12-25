// Settings (SPEC-15 PR 3, INV-72). The company, the tax rates and the defaults save only through Save, which says why
// it is disabled; leaving with unsaved changes asks first. The other sections save on their own buttons, so Save hides
// there unless something is unsaved. The form is derived from the server value (§4.1). Every section stays mounted and
// only the chosen one shows, so switching keeps edits and moves nothing above it; messages have reserved slots (C8).
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { type FieldErrors, FormProvider, useForm } from "react-hook-form";

import { cn } from "../../../lib/cn.ts";
import { serverErrors, showServerErrors } from "../../../lib/form-errors.ts";
import { LOGIN } from "../../../lib/session.ts";
import { Button, ButtonGroup, ConfirmDialog, PageHeader, useToast } from "../../common/index.ts";
import { AssistantKeysField } from "./AssistantKeysField.tsx";
import { BackupPanel } from "./BackupPanel.tsx";
import { BhelLoginField } from "./BhelLoginField.tsx";
import { BuyersSection } from "./BuyersSection.tsx";
import { PasswordPanel } from "./PasswordPanel.tsx";
import {
  settingsBody,
  type SettingsFormInput,
  type SettingsFormOutput,
  SUPPLIER_SERVER_FIELDS,
  supplierBody,
  toForm,
  zSettingsForm,
} from "./profile.ts";
import { SupplierProfileFields } from "./ProfileFields.tsx";
import { SystemDefaultsFields } from "./SystemDefaultsFields.tsx";
import { settingsQuery, supplierQuery, useSaveSettings } from "./useSettings.ts";

const SECTIONS = [
  { id: "company", label: "Your company" },
  { id: "bhel", label: "BHEL login" },
  { id: "assistant", label: "Assistant" },
  { id: "buyers", label: "Buyers" },
  { id: "tax", label: "Tax and defaults" },
  { id: "backup", label: "Backup" },
  { id: "password", label: "Password" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const HELP: Record<SectionId, string> = {
  company: "Printed on every challan and invoice.",
  bhel: "Used to get your orders and store receipts from the BHEL website. Saved only on this computer.",
  assistant: "Lets you ask about your work by typing or speaking. The keys are saved only on this computer.",
  buyers: "The BHEL units you send goods to.",
  tax: "New invoices use the CGST and SGST rates. Invoices you already made do not change.",
  backup: "A copy of all your work. The app makes one by itself on the first start of each day.",
  password: "What you type to log in to this app.",
};

/** The API's field paths as the form's. */
const SERVER_FIELDS = {
  ...SUPPLIER_SERVER_FIELDS,
  "preferences.igst_pct": "defaults.igstPct",
} as const;

/** Why Save is disabled, or null when it is enabled. */
function saveBlockedBy(state: {
  loaded: boolean;
  isDirty: boolean;
  errors: FieldErrors<SettingsFormInput>;
}): string | null {
  if (!state.loaded) return "Loading...";
  if (state.errors.supplier) return "Correct the red fields in Your company";
  if (state.errors.rates || state.errors.defaults) return "Correct the red fields in Tax and defaults";
  return state.isDirty ? null : "No changes to save";
}

/** One section: its title, one line on what it is for, and its fields. Hidden, not removed, when not chosen. */
function Section({ id, shown, children }: Readonly<{ id: SectionId; shown: SectionId; children: ReactNode }>) {
  return (
    <section hidden={id !== shown} aria-labelledby={`settings-${id}`} className="p-4">
      <h2 id={`settings-${id}`} className="role-section-title">
        {SECTIONS.find((s) => s.id === id)?.label}
      </h2>
      <p className="mb-4 role-helper-text">{HELP[id]}</p>
      {children}
    </section>
  );
}

/** Why loading or saving did not work, with a way to read the stored settings again; its place is always kept. */
function ProblemLine(props: Readonly<{ message: string | undefined; canReload: boolean; onReload(): void }>) {
  return (
    <div className="flex min-h-9 items-center gap-3">
      <p role="alert" className="text-error role-body-text-sm">
        {props.message}
      </p>
      {props.canReload && (
        <Button type="button" variant="outline" size="sm" onClick={props.onReload}>
          Load again
        </Button>
      )}
    </div>
  );
}

export function SettingsScreen() {
  const [section, setSection] = useState<SectionId>("company");
  const supplier = useQuery(supplierQuery);
  const settings = useQuery(settingsQuery);
  const loaded = supplier.data !== undefined && settings.data !== undefined;
  const values = useMemo(
    () => (supplier.data && settings.data ? toForm(supplier.data, settings.data) : undefined),
    [supplier.data, settings.data],
  );
  const form = useForm<SettingsFormInput, unknown, SettingsFormOutput>({
    resolver: zodResolver(zSettingsForm),
    mode: "onChange",
    ...(values ? { values } : {}),
    resetOptions: { keepDirtyValues: true },
  });
  const { isDirty, isSubmitting, errors } = form.formState;
  const save = useSaveSettings();
  const { toast } = useToast();

  // A password change or reset ends the session: unsaved edits cannot be saved, so the way to the login is not held.
  const blocker = useBlocker({
    shouldBlockFn: ({ next }) => isDirty && next.pathname !== LOGIN,
    enableBeforeUnload: () => isDirty,
    withResolver: true,
  });

  const submit = form.handleSubmit(async (values) => {
    if (!supplier.data || !settings.data) return;
    const { dirtyFields } = form.formState;
    const { id: _id, ...stored } = supplier.data;
    try {
      await save.mutateAsync({
        supplier: dirtyFields.supplier ? supplierBody(stored, values.supplier) : null,
        settings: dirtyFields.rates || dirtyFields.defaults ? settingsBody(settings.data, values) : null,
      });
    } catch (error) {
      showServerErrors(form.setError, error, SERVER_FIELDS);
      return;
    }
    form.reset(form.getValues());
    toast("Settings saved", "", "success");
  });

  const reload = async (): Promise<void> => {
    const [s, t] = await Promise.all([supplier.refetch(), settings.refetch()]);
    if (s.data && t.data) form.reset(toForm(s.data, t.data));
  };

  const blockedBy = saveBlockedBy({ loaded, isDirty, errors });
  const loadError = supplier.error ?? settings.error;
  const conflict = save.error !== null && serverErrors(save.error).conflict;
  const usesSave = section === "company" || section === "tax" || isDirty;

  return (
    <div className="flex h-full flex-col gap-4">
      <PageHeader
        title="Settings"
        subtitle="Set these once. Change them when something changes."
        action={
          <div className={cn("flex items-center gap-3", !usesSave && "invisible")}>
            <span id="save-reason" aria-live="polite" className="w-80 text-right role-helper-text">
              {blockedBy ?? ""}
            </span>
            <Button
              type="submit"
              form="settings-form"
              disabled={blockedBy !== null}
              loading={isSubmitting}
              aria-describedby="save-reason"
            >
              Save
            </Button>
          </div>
        }
      />

      <ButtonGroup
        label="Settings sections"
        options={SECTIONS}
        value={section}
        onChange={setSection}
        className="self-start"
      />

      <div className="min-h-[400px] rounded-md border border-border bg-surface">
        {loaded ? (
          <>
            <FormProvider {...form}>
              <form id="settings-form" onSubmit={(e) => void submit(e)} noValidate>
                <Section id="company" shown={section}>
                  <SupplierProfileFields />
                </Section>
                <Section id="tax" shown={section}>
                  <SystemDefaultsFields />
                </Section>
              </form>
            </FormProvider>
            {/* Outside the Save form: these save on their own buttons. */}
            <Section id="bhel" shown={section}>
              <BhelLoginField />
            </Section>
            <Section id="assistant" shown={section}>
              <AssistantKeysField />
            </Section>
            <Section id="buyers" shown={section}>
              <BuyersSection />
            </Section>
            <Section id="backup" shown={section}>
              <BackupPanel />
            </Section>
            <Section id="password" shown={section}>
              <PasswordPanel />
            </Section>
          </>
        ) : (
          <div className="flex h-[400px] items-center justify-center role-empty-text">
            {loadError ? "Settings could not be opened." : "Loading..."}
          </div>
        )}
      </div>

      <ProblemLine
        message={errors.root?.message ?? loadError?.message}
        canReload={conflict || loadError !== null}
        onReload={() => void reload()}
      />

      <ConfirmDialog
        open={blocker.status === "blocked"}
        onClose={() => blocker.reset?.()}
        onConfirm={() => blocker.proceed?.()}
        title="Leave without saving?"
        warningText="You changed something in Settings and did not save it. If you leave now, the changes are lost."
        confirmLabel="Leave without saving"
        cancelLabel="Stay here"
      />
    </div>
  );
}
