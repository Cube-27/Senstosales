import type { Qty } from "@senstosales/domain";
import { fmtCount, fmtMoney } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";

import { useNumberCheck } from "../../../hooks/useNumberCheck.ts";
import { api, apiQuery, useMarkStale } from "../../../lib/api.ts";
import { Save } from "../../../lib/icons.ts";
import { todayIst } from "../../../lib/today.ts";
import { Button, PageHeader, QueryState, SaveBar, Sheet } from "../../common/index.ts";
import {
  formDefaults,
  formTotals,
  type InvoiceFormValues,
  invoiceCreateBody,
  lineQty,
  type Preview,
} from "./invoice-form.ts";
import { InvoiceCells, InvoiceGrid } from "./InvoiceCells.tsx";
import { AmountInWords } from "./InvoiceSheet.tsx";

/** What saving will do, in one line. */
function summaryOf(preview: Preview | null, qty: readonly Qty[], total: string): string {
  if (preview === null) return "Type the challan or order number to begin.";
  const all = preview.lines.length;
  const filled = preview.lines.filter((line, i) => lineQty(line, qty[i]) > 0).length;
  const items = preview.dc === null ? `${fmtCount(filled)} of ${fmtCount(all)}` : fmtCount(all);
  return `Invoice for ${items} ${all === 1 ? "item" : "items"}. Total ${total}`;
}

/** Something to look at in the save bar: a number that is taken, else items over what is not invoiced yet. */
function noteOf(preview: Preview | null, qty: readonly Qty[], taken: boolean): string | null {
  if (taken) return "This invoice number is already used. Type another number.";
  const over = (preview?.lines ?? [])
    .filter((line, i) => line.qty === null && lineQty(line, qty[i]) > line.uninvoicedQty)
    .map((line) => line.poItemNo);
  // Allowed (INV-05, INV-31): shown, never enforced.
  return over.length === 0 ? null : `More than what is left: item ${over.join(", ")}. You can still save.`;
}

/** The sheet over a challan's or an order's preview; `preview` is null until one is linked. */
function InvoiceFormView({ preview }: { readonly preview: Preview | null }) {
  const navigate = useNavigate();
  const router = useRouter();
  const markStale = useMarkStale();
  const form = useForm<InvoiceFormValues>({ defaultValues: formDefaults(preview, todayIst()) });
  const [number, invoiceDate, qty] = form.watch(["number", "invoiceDate", "qty"]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const check = useNumberCheck("invoice.numberCheck", number, invoiceDate, 3);
  // Recomputed each render: react-hook-form keeps the same array while its entries change.
  const { lines: taxes, totals } = formTotals(preview, qty);
  const total = fmtMoney(totals.total, { gemc: preview?.po.isGemc ?? false });

  async function save() {
    if (preview === null) return;
    const body = invoiceCreateBody(preview, form.getValues());
    if (body.error !== undefined) {
      setError(body.error);
      form.setFocus(body.field);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const invoice = await api.request("invoice.create", { body });
      markStale("invoice", "dc", "po");
      void navigate({ to: "/invoice/$id", params: { id: invoice.id } });
    } catch (e) {
      // A taken `(number, FY)` is a 409 that names both (INV-22).
      check.refused(e, { number: body.number, date: body.invoiceDate });
      setError(e instanceof Error ? e.message : "The invoice could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormProvider {...form}>
      <div className="flex flex-col gap-4">
        <PageHeader
          title="New invoice"
          subtitle="Type in the yellow cells, as in Excel."
          onBack={() => router.history.back()}
        />
        <Sheet title="TAX INVOICE">
          <InvoiceCells preview={preview} numberError={check.taken ? "Already used" : undefined} />
          <InvoiceGrid preview={preview} taxes={taxes} totals={totals} />
          <AmountInWords total={totals.total} />
        </Sheet>
        <SaveBar summary={summaryOf(preview, qty, total)} note={noteOf(preview, qty, check.taken)} error={error}>
          <Button variant="outline" onClick={() => router.history.back()} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={() => void save()}
            loading={saving}
            disabled={preview === null || check.taken || check.checking}
          >
            <Save aria-hidden />
            Save invoice
          </Button>
        </SaveBar>
      </div>
    </FormProvider>
  );
}

/** `/invoice/create` (SPEC-18 §2): from a DC (lines locked, INV-29) or a PO (any `qty > 0`, INV-31), or link one. */
export function InvoiceForm({
  dcId,
  poId,
}: {
  readonly dcId?: string | undefined;
  readonly poId?: string | undefined;
}) {
  const fromDc = useQuery({
    ...apiQuery("invoice.previewDc", { params: { dcId: dcId ?? "" } }),
    enabled: dcId !== undefined,
  });
  const fromPo = useQuery({
    ...apiQuery("invoice.previewPo", { params: { poId: poId ?? "" } }),
    enabled: dcId === undefined && poId !== undefined,
  });
  const preview = dcId !== undefined ? fromDc : fromPo;
  if (dcId === undefined && poId === undefined) return <InvoiceFormView preview={null} />;
  if (!preview.data) return <QueryState error={preview.error} />;
  return <InvoiceFormView preview={preview.data} />;
}
