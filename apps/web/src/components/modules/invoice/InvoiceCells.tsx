// The new invoice's cells to type in, placed as on the printed TAX INVOICE: the buyer, the document cells and the item
// grid.
import { type LineTax, sumQty } from "@senstosales/domain";
import { fmtDate, fmtQty } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useFormContext } from "react-hook-form";

import { apiQuery } from "../../../lib/api.ts";
import { isCountText } from "../../../lib/text.ts";
import {
  Autocomplete,
  DatePicker,
  Input,
  QuantityInput,
  sheetCell,
  SheetField,
  SheetTable,
  SheetTextarea,
  SheetValue,
} from "../../common/index.ts";
import { DocPicker, type SearchHit } from "../DocPicker.tsx";
import { type InvoiceFormValues, lineQty, type Preview } from "./invoice-form.ts";
import { CellPair, invoiceColumns, InvoiceRow, InvoiceTop, InvoiceTotalRow } from "./InvoiceSheet.tsx";
import { ChallanLink, OrderLink, SupplierBlock } from "./parties.tsx";

/** The first rows of the sheet are its top cells; the items follow. */
const ITEMS_ROW = 10;

type TextField = "gemcNumber" | "despatchDocNo" | "paymentTerms" | "srvNo" | "transporter" | "destination";

/** The buyer: a BHEL unit picked from the list fills the name, GSTIN and state; none is preselected (EC-46). */
function BuyerCells() {
  const { register, setValue, control } = useFormContext<InvoiceFormValues>();
  const buyers = useQuery(apiQuery("buyers.list"));
  const [search, setSearch] = useState("");
  const all = buyers.data ?? [];
  const options = all
    .filter((b) => b.unitName.toLowerCase().includes(search.trim().toLowerCase()))
    .map((b) => ({ value: b.id, label: b.unitName, subLabel: b.gstin ?? "" }));
  const pick = (id: string) => {
    const buyer = all.find((b) => b.id === id);
    setValue("buyerName", buyer?.unitName ?? "");
    setValue("buyerGstin", buyer?.gstin ?? "");
    setValue("buyerState", buyer?.state ?? "");
    setValue("buyerStateCode", buyer?.stateCode ?? "");
  };
  return (
    <>
      <Controller
        control={control}
        name="buyerName"
        render={({ field }) => {
          const cell = { ref: field.ref, ...sheetCell(4, 0) };
          return (
            <SheetField label="Buyer">
              <Autocomplete
                {...cell}
                placeholder="Choose the buyer"
                options={options}
                value={options.find((o) => o.label === field.value)?.value ?? field.value}
                loading={buyers.isFetching}
                onSearch={setSearch}
                onChange={pick}
              />
            </SheetField>
          );
        }}
      />
      <SheetField label="Buyer Address">
        <SheetTextarea {...register("buyerAddress")} {...sheetCell(5, 0)} />
      </SheetField>
      <SheetField label="GSTIN/UIN">
        <Input {...register("buyerGstin")} {...sheetCell(6, 0)} />
      </SheetField>
      <SheetField label="State Name">
        <Input {...register("buyerState")} {...sheetCell(7, 0)} />
      </SheetField>
    </>
  );
}

function DateCell({
  name,
  label,
  row,
}: {
  readonly name: "invoiceDate" | "gemcDate" | "srvDate";
  readonly label: string;
  readonly row: number;
}) {
  const { control } = useFormContext<InvoiceFormValues>();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <SheetField label={label}>
          <DatePicker ref={field.ref} value={field.value} onChange={field.onChange} {...sheetCell(row, 2)} />
        </SheetField>
      )}
    />
  );
}

interface InvoiceCellsProps {
  readonly preview: Preview | null;
  readonly numberError: string | undefined;
  /** A challan or an order was picked for the invoice. */
  onLink(hit: SearchHit): void;
}

/** Where the invoice comes from: its challan once linked, else the box to find the challan or order by. */
function SourceCells({ preview, onLink }: Readonly<Pick<InvoiceCellsProps, "preview" | "onLink">>) {
  if (preview === null) {
    return (
      <SheetField label="Challan or order">
        <DocPicker types={["dc", "po"]} placeholder="Type the challan or order number" autoFocus onLink={onLink} />
      </SheetField>
    );
  }
  return (
    <CellPair>
      <SheetValue label="Challan No" value={<ChallanLink dc={preview.dc} />} />
      <SheetValue label="Challan Date" value={fmtDate(preview.dc?.date ?? null)} />
    </CellPair>
  );
}

/** The sheet's top part. The number is typed, never suggested (INV-27). */
export function InvoiceCells({ preview, numberError, onLink }: Readonly<InvoiceCellsProps>) {
  const { register } = useFormContext<InvoiceFormValues>();
  const text = (name: TextField, label: string, row: number, col: number) => (
    <SheetField label={label}>
      <Input {...register(name)} {...sheetCell(row, col)} />
    </SheetField>
  );
  return (
    <InvoiceTop
      parties={
        <>
          <SupplierBlock supplier={preview?.header ?? null} />
          <BuyerCells />
        </>
      }
    >
      <CellPair>
        <SheetField label="Invoice No." error={numberError}>
          <Input {...register("number")} autoComplete="off" autoFocus={preview !== null} {...sheetCell(0, 1)} />
        </SheetField>
        <DateCell name="invoiceDate" label="Dated" row={0} />
      </CellPair>
      <CellPair>
        {text("gemcNumber", "GEMC No", 1, 1)}
        <DateCell name="gemcDate" label="GEMC Date" row={1} />
      </CellPair>
      <SourceCells preview={preview} onLink={onLink} />
      <CellPair>
        <SheetValue label="Buyer's Order No." value={preview && <OrderLink po={preview.po} />} />
        <SheetValue label="Order Date" value={fmtDate(preview?.header.buyersOrderDate ?? null)} />
      </CellPair>
      <CellPair>
        {text("despatchDocNo", "Despatch Document No.", 4, 1)}
        {text("paymentTerms", "Terms of Payment", 4, 2)}
      </CellPair>
      <CellPair>
        {text("srvNo", "SRV No", 5, 1)}
        <DateCell name="srvDate" label="SRV Dt." row={5} />
      </CellPair>
      <CellPair>
        {text("transporter", "Despatched through", 6, 1)}
        {text("destination", "Destination", 6, 2)}
      </CellPair>
      <CellPair>
        <SheetField label="Vehicle No">
          <Input {...register("vehicleNo")} {...sheetCell(7, 1)} />
        </SheetField>
        <SheetField label="LR No">
          <Input {...register("lrNo")} {...sheetCell(7, 2)} />
        </SheetField>
      </CellPair>
      <SheetField label="Terms of Delivery">
        <Input {...register("termsOfDelivery")} {...sheetCell(8, 1)} />
      </SheetField>
    </InvoiceTop>
  );
}

/** A line's quantity: the challan's, locked (INV-29); or typed, with what is not invoiced yet as a hint (INV-05). */
function QtyCell({ line, index }: { readonly line: Preview["lines"][number]; readonly index: number }) {
  const { control } = useFormContext<InvoiceFormValues>();
  if (line.qty !== null) return <SheetTable.Cell align="right">{fmtQty(line.qty)}</SheetTable.Cell>;
  return (
    <SheetTable.Cell input align="right">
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
            aria-label={`Quantity of item ${line.poItemNo}`}
            {...sheetCell(ITEMS_ROW + index, 4)}
          />
        )}
      />
      <span className="block px-3 pb-1 role-helper-text">{`Left: ${fmtQty(line.uninvoicedQty)}`}</span>
    </SheetTable.Cell>
  );
}

function EntryRow({
  line,
  index,
  tax,
  gemc,
}: {
  readonly line: Preview["lines"][number];
  readonly index: number;
  readonly tax: LineTax;
  readonly gemc: boolean;
}) {
  const { register, watch } = useFormContext<InvoiceFormValues>();
  const row = ITEMS_ROW + index;
  return (
    <InvoiceRow line={line} tax={tax} gemc={gemc}>
      <SheetTable.Cell input>
        <Input
          {...register(`hsn.${index}`)}
          className="text-center"
          aria-label={`HSN of item ${line.poItemNo}`}
          {...sheetCell(row, 2)}
        />
      </SheetTable.Cell>
      <SheetTable.Cell input>
        <Input
          {...register(`packets.${index}`)}
          inputMode="numeric"
          className="text-right"
          aria-label={`Packets of item ${line.poItemNo}`}
          aria-invalid={!isCountText(watch(`packets.${index}`))}
          {...sheetCell(row, 3)}
        />
      </SheetTable.Cell>
      <QtyCell line={line} index={index} />
    </InvoiceRow>
  );
}

/** The item grid with its Total; the amounts are the domain's (INV-41). */
export function InvoiceGrid({
  preview,
  taxes,
  totals,
}: {
  readonly preview: Preview | null;
  readonly taxes: readonly LineTax[];
  readonly totals: LineTax;
}) {
  const { watch } = useFormContext<InvoiceFormValues>();
  const qty = watch("qty");
  const lines = preview?.lines ?? [];
  const gemc = preview?.po.isGemc ?? false;
  let empty: string | null = null;
  if (lines.length === 0) empty = preview ? "Nothing here to invoice." : "Type the challan or order number above.";
  return (
    <SheetTable columns={invoiceColumns(preview)} empty={empty}>
      {lines.map((line, i) => (
        <EntryRow
          key={line.poItemId + (line.dcItemId ?? "")}
          line={line}
          index={i}
          tax={taxes[i] ?? totals}
          gemc={gemc}
        />
      ))}
      <InvoiceTotalRow qty={sumQty(lines.map((line, i) => lineQty(line, qty[i])))} totals={totals} gemc={gemc} />
    </SheetTable>
  );
}
