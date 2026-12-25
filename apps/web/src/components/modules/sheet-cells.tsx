// The cells the order, challan and invoice sheets share.
import type { IsoDate, Qty } from "@senstosales/domain";
import { Controller, useFormContext } from "react-hook-form";

import { DatePicker, QuantityInput, sheetCell, SheetField } from "../common/index.ts";

type DateName = "poDate" | "gemcDate" | "dcDate" | "invoiceDate" | "srvDate";

interface CellProps<Name> {
  readonly name: Name;
  readonly label: string;
  readonly row: number;
  readonly col: number;
}

/** A date of the sheet's top part. */
export function DateCell({ name, label, row, col }: Readonly<CellProps<DateName>>) {
  const { control } = useFormContext<Record<DateName, IsoDate | "">>();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <SheetField label={label}>
          <DatePicker ref={field.ref} value={field.value} onChange={field.onChange} {...sheetCell(row, col)} />
        </SheetField>
      )}
    />
  );
}

/** The quantity typed for an item, inside its `SheetTable.Cell`. */
export function QtyInput({ name, label, row, col }: Readonly<CellProps<`qty.${number}` | `items.${number}.ordQty`>>) {
  const { control } = useFormContext<{ qty: Qty[]; items: { ordQty: Qty }[] }>();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <QuantityInput
          ref={field.ref}
          value={field.value}
          onChange={field.onChange}
          className="text-right"
          placeholder=""
          aria-label={label}
          {...sheetCell(row, col)}
        />
      )}
    />
  );
}
