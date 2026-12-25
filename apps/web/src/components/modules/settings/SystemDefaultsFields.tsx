// The Tax and defaults fields: the financial year, and the IGST/CGST/SGST rates. Part of the Save form; CGST and SGST
// are the rates copied onto invoices (A2-4), the rest are stored preferences. Base Currency is gone (owner answer 18).
import { Controller, useFormContext } from "react-hook-form";

import { FormField, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../common/index.ts";
import { FY_CYCLE_LABELS, type SettingsFormInput } from "./profile.ts";
import { RateField } from "./ProfileFields.tsx";

function FinancialYearField() {
  const { control } = useFormContext<SettingsFormInput>();
  return (
    <Controller
      control={control}
      name="defaults.fyCycle"
      render={({ field }) => (
        <FormField label="Financial year">
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger onBlur={field.onBlur}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FY_CYCLE_LABELS).map(([id, text]) => (
                <SelectItem key={id} value={id}>
                  {text}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}
    />
  );
}

export function SystemDefaultsFields() {
  return (
    <div className="grid max-w-2xl grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
      <RateField name="rates.cgstPct" label="CGST %" />
      <RateField name="rates.sgstPct" label="SGST %" />
      <RateField name="defaults.igstPct" label="IGST %" />
      <FinancialYearField />
    </div>
  );
}
