// The purchase order's sheet: the order's cells, the items to type or paste in, and the consignee and remarks.
import { type Money, sumQty } from "@senstosales/domain";
import { fmtMoney, fmtQty } from "@senstosales/schemas";
import type { ClipboardEvent } from "react";
import { flushSync } from "react-dom";
import { Controller, type FieldPathByValue, useFieldArray, useFormContext } from "react-hook-form";

import {
  Button,
  DatePicker,
  Input,
  type LineColumn,
  QuantityInput,
  sheetCell,
  SheetField,
  SheetTable,
  SheetTextarea,
} from "../../common/index.ts";
import { type FormValues, itemValue, newItems } from "./po-form.ts";

/** The first rows of the sheet are its top cells; the items follow, then the cells under them. */
const ITEMS_ROW = 10;
const FOOT_ROW = 10_000;

type TextCell = readonly [name: FieldPathByValue<FormValues, string>, label: string];
type DateName = "poDate" | "gemcDate";

/** The order's cells in three columns, read down each; a date is a cell of its own kind. */
const COLUMNS: readonly (readonly (TextCell | readonly [DateName, string])[])[] = [
  [
    ["poNumber", "PO No."],
    ["poDate", "PO Date"],
    ["orderType", "Order Type"],
    ["raw.department", "Department"],
    ["quotation", "Quotation Ref"],
  ],
  [
    ["raw.supplierName", "Supplier Name"],
    ["raw.supplierCode", "Supplier Code"],
    ["raw.supplierGstin", "Supplier GSTIN"],
    ["raw.ourRef", "Our Ref"],
    ["raw.rcNo", "RC Number"],
  ],
  [
    ["gemcNumber", "GEMC No"],
    ["gemcDate", "GEMC Date"],
    ["raw.tinNo", "TIN No"],
    ["raw.eccNo", "ECC No"],
    ["raw.mpctNo", "MPCT No"],
  ],
];

const isDate = (name: string): name is DateName => name === "poDate" || name === "gemcDate";

function DateCell({
  name,
  label,
  row,
  col,
}: {
  readonly name: DateName;
  readonly label: string;
  readonly row: number;
  readonly col: number;
}) {
  const { control } = useFormContext<FormValues>();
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

export function OrderCells() {
  const { register } = useFormContext<FormValues>();
  return (
    <div className="grid grid-cols-3 divide-x divide-sheet-line">
      {COLUMNS.map((cells, col) => (
        <div key={col}>
          {cells.map(([name, label], row) =>
            isDate(name) ? (
              <DateCell key={name} name={name} label={label} row={row} col={col} />
            ) : (
              <SheetField key={name} label={label}>
                <Input {...register(name)} autoComplete="off" {...sheetCell(row, col)} />
              </SheetField>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

const ITEM_COLUMNS: readonly LineColumn[] = [
  { label: "Sl. No.", width: "w-16", align: "center" },
  { label: "Description", align: "left" },
  { label: "Material code", width: "w-36", align: "left" },
  { label: "Unit", width: "w-20", align: "left" },
  { label: "Quantity", width: "w-28", align: "right" },
  { label: "Rate", width: "w-32", align: "right" },
  { label: "Value", width: "w-36", align: "right" },
  { label: "", width: "w-24", align: "center" },
];

function ItemRow({ index, gemc, onRemove }: { readonly index: number; readonly gemc: boolean; onRemove(): void }) {
  const { register, control, watch } = useFormContext<FormValues>();
  const item = watch(`items.${index}`);
  const row = ITEMS_ROW + index;
  const of = `of item ${item.poItemNo}`;
  return (
    <tr>
      <SheetTable.Cell align="center">{item.poItemNo}</SheetTable.Cell>
      <SheetTable.Cell input>
        <Input {...register(`items.${index}.description`)} aria-label={`Description ${of}`} {...sheetCell(row, 1)} />
      </SheetTable.Cell>
      <SheetTable.Cell input>
        <Input {...register(`items.${index}.materialCode`)} aria-label={`Material code ${of}`} {...sheetCell(row, 2)} />
      </SheetTable.Cell>
      <SheetTable.Cell input>
        <Input {...register(`items.${index}.unit`)} aria-label={`Unit ${of}`} {...sheetCell(row, 3)} />
      </SheetTable.Cell>
      <SheetTable.Cell input>
        <Controller
          control={control}
          name={`items.${index}.ordQty`}
          render={({ field }) => (
            <QuantityInput
              ref={field.ref}
              value={field.value}
              onChange={field.onChange}
              className="text-right"
              placeholder=""
              aria-label={`Quantity ${of}`}
              {...sheetCell(row, 4)}
            />
          )}
        />
      </SheetTable.Cell>
      <SheetTable.Cell input>
        <Input
          {...register(`items.${index}.rate`)}
          inputMode="decimal"
          className="text-right"
          aria-label={`Rate ${of}`}
          title={gemc ? "Rate with GST included" : undefined}
          {...sheetCell(row, 5)}
        />
      </SheetTable.Cell>
      <SheetTable.Cell align="right">{fmtMoney(itemValue(item), { gemc })}</SheetTable.Cell>
      <SheetTable.Cell align="center">
        <Button variant="ghost" size="sm" aria-label={`Remove item ${item.poItemNo}`} onClick={onRemove}>
          Remove
        </Button>
      </SheetTable.Cell>
    </tr>
  );
}

/** The items to type in. A block pasted from Excel adds the rows it needs before the sheet fills them. */
export function ItemGrid({
  storedItemNos,
  total,
  gemc,
}: {
  readonly storedItemNos: readonly number[];
  readonly total: Money;
  readonly gemc: boolean;
}) {
  const { control, getValues } = useFormContext<FormValues>();
  const items = useFieldArray({ control, name: "items" });
  const rows = items.fields.length;

  const addForPaste = (e: ClipboardEvent<HTMLElement>) => {
    const at = e.target instanceof HTMLInputElement ? e.target.dataset["cell"] : undefined;
    if (at === undefined) return;
    const lines = e.clipboardData.getData("text/plain").replaceAll("\r", "").replace(/\n+$/, "").split("\n").length;
    const missing = Number(at.split(",")[0]) - ITEMS_ROW + lines - rows;
    if (lines === 1 || missing <= 0) return;
    // In the page before the sheet's own paste, which runs next, looks for the cells.
    flushSync(() => items.append(newItems(missing, getValues("items"), storedItemNos), { shouldFocus: false }));
  };

  return (
    <div onPasteCapture={addForPaste}>
      <SheetTable columns={ITEM_COLUMNS} empty={rows === 0 ? 'No items. Press "Add item".' : null}>
        {items.fields.map((field, i) => (
          <ItemRow key={field.id} index={i} gemc={gemc} onRemove={() => items.remove(i)} />
        ))}
        <tr className="bg-sheet-head">
          <SheetTable.Cell />
          <SheetTable.Cell>Total</SheetTable.Cell>
          <SheetTable.Cell />
          <SheetTable.Cell />
          <SheetTable.Cell align="right">{fmtQty(sumQty(getValues("items").map((i) => i.ordQty)))}</SheetTable.Cell>
          <SheetTable.Cell />
          <SheetTable.Cell align="right">{fmtMoney(total, { gemc })}</SheetTable.Cell>
          <SheetTable.Cell />
        </tr>
      </SheetTable>
      <div className="border-b border-sheet-line p-2">
        <Button variant="ghost" size="sm" onClick={() => items.append(newItems(1, getValues("items"), storedItemNos))}>
          Add item
        </Button>
      </div>
    </div>
  );
}

/** The cells under the items. */
export function OrderFoot() {
  const { register } = useFormContext<FormValues>();
  return (
    <div className="grid grid-cols-2 divide-x divide-sheet-line">
      <div>
        <SheetField label="Consignee Name">
          <Input {...register("raw.consignee")} {...sheetCell(FOOT_ROW, 0)} />
        </SheetField>
        <SheetField label="Consignee Address">
          <SheetTextarea {...register("raw.consigneeAddress")} {...sheetCell(FOOT_ROW + 1, 0)} />
        </SheetField>
      </div>
      <div>
        <SheetField label="Inspection Terms">
          <Input {...register("raw.inspectionAt")} {...sheetCell(FOOT_ROW, 1)} />
        </SheetField>
        <SheetField label="Remarks">
          <SheetTextarea {...register("remarks")} {...sheetCell(FOOT_ROW + 1, 1)} />
        </SheetField>
      </div>
    </div>
  );
}
