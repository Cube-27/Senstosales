// The fields onboarding and settings share (SPEC-15 §2: onboarding uses the existing settings layout, same fields
// and order). Both read the form through react-hook-form's context; each field shows its error in place (C8).
import { type FieldPath, type FieldValues, get, useFormContext } from "react-hook-form";

import { cn } from "../../../lib/cn.ts";
import { FormField, Input } from "../../common/index.ts";

type Path = FieldPath<FieldValues>;

/** One text field bound to the form at `name`, with its help text and validation error. */
export function TextField({
  name,
  label,
  help,
  invalid,
  placeholder,
  className = "",
  type = "text",
  input,
}: {
  readonly name: Path;
  readonly label: string;
  readonly help?: string;
  /** What to type, shown in place of the form's own validation message; the API's messages show as they are. */
  readonly invalid?: string;
  readonly placeholder?: string;
  readonly className?: string;
  readonly type?: "text" | "password";
  /** Extra props for the input itself. */
  readonly input?: { readonly inputMode: "decimal"; readonly className: string };
}) {
  const { register, formState } = useFormContext();
  const error: { message?: string; type?: string } | undefined = get(formState.errors, name);
  // An error the validation found carries a type; one `showServerErrors` set does not.
  const message = error?.type !== undefined && invalid !== undefined ? invalid : error?.message;
  return (
    <FormField label={label} {...(help === undefined ? {} : { help })} error={message} className={className}>
      <Input type={type} placeholder={placeholder} {...input} {...register(name)} />
    </FormField>
  );
}

/** A percentage field: decimal text, right-aligned tabular figures. */
export function RateField({ name, label }: { readonly name: Path; readonly label: string }) {
  return <TextField name={name} label={label} invalid="Type a number, like 9 or 2.5" input={RATE_INPUT} />;
}

const RATE_INPUT = { inputMode: "decimal", className: "text-right tabular-nums" } as const;

/** The form's message for a refused write that no field took (`errors.root`), in a slot that is always there (C8). */
export function FormRootError({ className = "" }: { readonly className?: string }) {
  const { formState } = useFormContext();
  return (
    <p role="alert" className={cn("min-h-5 text-error role-body-text-sm", className)}>
      {formState.errors.root?.message}
    </p>
  );
}

/** The company's fields, in the legacy order (three columns). */
export function SupplierProfileFields() {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 md:grid-cols-3">
      <TextField name="supplier.name" label="Company name" placeholder="Example Industries" />
      <TextField name="supplier.contact" label="Phone" />
      <TextField name="supplier.email" label="Email" placeholder="name@example.com" />
      <TextField name="supplier.gstin" label="GSTIN" help="15 letters and numbers" />
      <TextField name="supplier.address" label="Address" />
      <TextField name="supplier.description" label="What your company does" help="Printed under the company name" />
      <TextField name="supplier.state" label="State" />
      <TextField name="supplier.stateCode" label="State code" help="The first 2 digits of the GSTIN" />
      <TextField
        name="supplier.jurisdiction"
        label="City for court cases (jurisdiction)"
        help="Printed on the invoice"
      />
      <TextField name="supplier.placeOfSupply" label="Place of supply" help="Filled in on every new invoice" />
      <TextField name="supplier.hsn" label="HSN code" help="Filled in on every new invoice" />
    </div>
  );
}
