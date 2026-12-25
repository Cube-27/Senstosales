// The parts of the challan's sheet, laid out as the printed DC (SPEC-12 §4.1): the top cells, the item grid and the
// numbered remarks.
import { qtyValue, type Qty, sumMoney, sumQty } from "@senstosales/domain";
import { fmtDate, fmtMoney, fmtQty } from "@senstosales/schemas";
import { Controller, useFieldArray, useFormContext } from "react-hook-form";

import {
  Button,
  DatePicker,
  Input,
  type LineColumn,
  materialTitle,
  QuantityInput,
  sheetCell,
  SheetField,
  SheetTable,
} from "../../common/index.ts";
import { isCountText } from "../../../lib/text.ts";
import { DocPicker, type SearchHit } from "../DocPicker.tsx";
import type { DcFormValues, Dispatchable, DispatchItem } from "./dc-form.ts";

/** The first rows of the sheet are its top cells; the items follow, then the remarks. */
const ITEMS_ROW = 10;
const NOTES_ROW = 10_000;

const COLUMNS: readonly LineColumn[] = [
  { label: "Sl. No.", width: "w-16", align: "center" },
  { label: "Description", align: "left" },
  { label: "Ordered", width: "w-24", align: "right" },
  { label: "Left to send", width: "w-28", align: "right" },
  { label: "Quantity", width: "w-28", align: "right" },
  { label: "Unit", width: "w-16", align: "center" },
  { label: "Packets", width: "w-24", align: "right" },
  { label: "Value", width: "w-36", align: "right" },
];

/** Each line's value (qty × the PO rate) and their total, from the typed quantities. */
export function lineValues(items: readonly DispatchItem[], qty: readonly Qty[]) {
  const values = items.map((item, i) => qtyValue(qty[i] ?? sumQty([]), item.rate));
  return { values, total: sumMoney(values) };
}

interface ChallanCellsProps {
  readonly data: Dispatchable | null;
  readonly numberError: string | undefined;
  /** An order was picked for the challan. */
  onLink(hit: SearchHit): void;
}

/** The order's cell: its number once linked, else the box to find it by. */
function OrderCell({ data, onLink }: Readonly<Pick<ChallanCellsProps, "data" | "onLink">>) {
  if (data === null) {
    return (
      <SheetField label="Your Order No.">
        <DocPicker types={["po"]} placeholder="Type the order number" autoFocus onLink={onLink} />
      </SheetField>
    );
  }
  return (
    <SheetField label="Your Order No." readOnly>
      <span>{data.po.poNumber}</span>
    </SheetField>
  );
}

/** The sheet's top cells, placed as on the printed DC. The GC number and date show the DC's until typed (INV-26). */
export function ChallanCells({ data, numberError, onLink }: Readonly<ChallanCellsProps>) {
  const { register, control, watch, setValue } = useFormContext<DcFormValues>();
  const [number, dcDate, gcNumber, gcDate] = watch(["number", "dcDate", "gcNumber", "gcDate"]);
  return (
    <div className="grid grid-cols-2 divide-x divide-sheet-line">
      <div>
        <OrderCell data={data} onLink={onLink} />
        <SheetField label="Consignee">
          <Input {...register("consigneeName")} {...sheetCell(1, 0)} />
        </SheetField>
        <SheetField label="GC No.">
          <Input
            value={gcNumber ?? number}
            placeholder={number}
            onChange={(e) => setValue("gcNumber", e.target.value)}
            autoComplete="off"
            {...sheetCell(2, 0)}
          />
        </SheetField>
        <SheetField label="GC Date">
          <DatePicker value={gcDate ?? dcDate} onChange={(d) => setValue("gcDate", d)} {...sheetCell(3, 0)} />
        </SheetField>
      </div>
      <div>
        <SheetField label="Challan No." error={numberError}>
          {/* The first cell to type once the order is known; else the order's box is. */}
          <Input {...register("number")} autoComplete="off" autoFocus={data !== null} {...sheetCell(0, 1)} />
        </SheetField>
        <Controller
          control={control}
          name="dcDate"
          render={({ field }) => (
            <SheetField label="Date">
              <DatePicker ref={field.ref} value={field.value} onChange={field.onChange} {...sheetCell(1, 1)} />
            </SheetField>
          )}
        />
        <SheetField label="Our Ref">
          <Input {...register("ourRef")} {...sheetCell(2, 1)} />
        </SheetField>
        <SheetField label="Lot No.">
          <Input {...register("lotNo")} {...sheetCell(3, 1)} />
        </SheetField>
      </div>
    </div>
  );
}

function DispatchRow({ item, index, value }: Readonly<{ item: DispatchItem; index: number; value: string }>) {
  const { control, register, watch } = useFormContext<DcFormValues>();
  const row = ITEMS_ROW + index;
  return (
    <tr>
      <SheetTable.Cell align="center">{item.poItemNo}</SheetTable.Cell>
      <SheetTable.Cell title={materialTitle(item.materialCode, item.description)} className="truncate">
        {item.description || item.materialCode || "—"}
      </SheetTable.Cell>
      <SheetTable.Cell align="right">{fmtQty(item.ordQty)}</SheetTable.Cell>
      <SheetTable.Cell align="right">{fmtQty(item.balanceQty)}</SheetTable.Cell>
      <SheetTable.Cell input>
        <Controller
          control={control}
          name={`qty.${index}`}
          render={({ field }) => (
            <QuantityInput
              ref={field.ref}
              value={field.value}
              onChange={field.onChange}
              className="text-right"
              placeholder=""
              aria-label={`Quantity of item ${item.poItemNo}`}
              {...sheetCell(row, 4)}
            />
          )}
        />
      </SheetTable.Cell>
      <SheetTable.Cell align="center">{item.unit ?? "—"}</SheetTable.Cell>
      <SheetTable.Cell input>
        <Input
          {...register(`packets.${index}`)}
          inputMode="numeric"
          className="text-right"
          aria-label={`Packets of item ${item.poItemNo}`}
          aria-invalid={!isCountText(watch(`packets.${index}`))}
          {...sheetCell(row, 6)}
        />
      </SheetTable.Cell>
      <SheetTable.Cell align="right">{value}</SheetTable.Cell>
    </tr>
  );
}

/** The PO's items with what is left of each, and a quantity to type, with no cap (INV-32). */
export function DispatchGrid({ data }: { readonly data: Dispatchable | null }) {
  const { watch } = useFormContext<DcFormValues>();
  const items = data?.items ?? [];
  const { values } = lineValues(items, watch("qty"));
  const gemc = data?.po.isGemc ?? false;
  let empty: string | null = null;
  if (items.length === 0) empty = data ? "This order has no items to send." : "Type the order number above.";
  return (
    <SheetTable columns={COLUMNS} empty={empty}>
      {items.map((item, i) => (
        <DispatchRow key={item.id} item={item} index={i} value={fmtMoney(values[i] ?? sumMoney([]), { gemc })} />
      ))}
    </SheetTable>
  );
}

export function Remark({ no, children }: { readonly no: number | null; readonly children: string }) {
  return (
    <li className="flex min-h-9 items-center border-b border-sheet-line role-body-text-sm">
      <span className="w-16 shrink-0 text-center">{no}</span>
      <span>{children}</span>
    </li>
  );
}

/** The numbered remarks as the DC prints them; the user's notes are the lines to type in, from number 4. */
export function RemarkLines({ total }: { readonly total: string }) {
  const { control, register, watch } = useFormContext<DcFormValues>();
  const notes = useFieldArray({ control, name: "notes" });
  const [number, dcDate, gcNumber, gcDate, ourRef] = watch(["number", "dcDate", "gcNumber", "gcDate", "ourRef"]);
  // A cleared GC field is saved as the DC's (INV-26), so the line shows the DC's too.
  const gcOn = gcDate || dcDate;
  const gc = `Guarantee Certificate No. ${gcNumber || number || "—"}   Dt. ${gcOn === "" ? "—" : fmtDate(gcOn)}`;
  return (
    <section aria-label="Remarks">
      <ul>
        <Remark no={1}>GST Bill No. (filled in when the invoice is made)</Remark>
        <Remark no={2}>{gc}</Remark>
        <Remark no={3}>{`Dimension Report ${ourRef}`.trim()}</Remark>
        {notes.fields.map((note, i) => (
          <li key={note.id} className="flex min-h-9 items-center border-b border-sheet-line role-body-text-sm">
            <span className="w-16 shrink-0 text-center">{4 + i}</span>
            <span className="flex-1 border-l border-sheet-line sheet-input">
              <Input {...register(`notes.${i}.text`)} aria-label={`Note ${i + 1}`} {...sheetCell(NOTES_ROW + i, 0)} />
            </span>
          </li>
        ))}
        <Remark no={null}>{`Consignment Value of BHEL PO ${total}`}</Remark>
      </ul>
      <div className="p-2">
        <Button variant="ghost" size="sm" onClick={() => notes.append({ text: "" })}>
          Add another note
        </Button>
      </div>
    </section>
  );
}
