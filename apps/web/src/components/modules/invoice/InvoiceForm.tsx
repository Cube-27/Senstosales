import type { Qty } from "@senstosales/domain";
import { fmtCount, fmtMoney } from "@senstosales/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";

import { useNumberCheck } from "../../../hooks/useNumberCheck.ts";
import { usePick } from "../../../hooks/usePick.ts";
import { useSheetKey } from "../../../hooks/useSheetKey.ts";
import { api, apiQuery, useMarkStale } from "../../../lib/api.ts";
import { isChanged } from "../../../lib/form-defaults.ts";
import { Save } from "../../../lib/icons.ts";
import { todayIst } from "../../../lib/today.ts";
import { Button, LeaveGuard, PageHeader, QueryState, SaveBar, Sheet } from "../../common/index.ts";
import type { SearchHit } from "../DocPicker.tsx";
import {
  formDefaults,
  formTotals,
  type InvoiceFormValues,
  invoiceCreateBody,
  lineQty,
  type Preview,
  withPreview,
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

interface InvoiceFormViewProps {
  readonly preview: Preview | null;
  /** The picked challan or order is about to be in the address: this sheet stays. */
  onPick(id: string): void;
}

/** The sheet over a challan's or an order's preview; `preview` is null until one is linked. */
function InvoiceFormView({ preview, onPick }: Readonly<InvoiceFormViewProps>) {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const markStale = useMarkStale();
  const form = useForm<InvoiceFormValues>({ defaultValues: formDefaults(preview, todayIst()) });
  const [number, invoiceDate, qty] = form.watch(["number", "invoiceDate", "qty"]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pick = usePick();
  const check = useNumberCheck("invoice.numberCheck", number, invoiceDate, 3);
  // Recomputed each render: react-hook-form keeps the same array while its entries change.
  const { lines: taxes, totals } = formTotals(preview, qty);
  const total = fmtMoney(totals.total, { gemc: preview?.po.isGemc ?? false });

  /** Fills the sheet from the picked document, but for what is typed already, and goes on to the invoice number. */
  async function linkSource({ id, type }: SearchHit) {
    const wanted = pick.begin();
    setError(null);
    try {
      const picked = await (type === "dc"
        ? queryClient.fetchQuery(apiQuery("invoice.previewDc", { params: { dcId: id } }))
        : queryClient.fetchQuery(apiQuery("invoice.previewPo", { params: { poId: id } })));
      if (!wanted()) return;
      form.reset(withPreview(form.getValues(), picked, todayIst()), { keepFieldsRef: true });
      onPick(id);
      form.setFocus("number");
      // In place of the empty sheet, so Back and Cancel leave in one step.
      void navigate({
        to: "/invoice/create",
        search: type === "dc" ? { dc: id } : { po: id },
        replace: true,
        ignoreBlocker: true,
      });
    } catch (e) {
      if (wanted()) setError(e instanceof Error ? e.message : "It could not be opened. Try again.");
    }
  }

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
      void navigate({ to: "/invoice/$id", params: { id: invoice.id }, ignoreBlocker: true });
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
      <div ref={pick.sheet} className="flex flex-col gap-4">
        <PageHeader
          title="New invoice"
          subtitle="Type in the yellow cells, as in Excel."
          onBack={() => router.history.back()}
        />
        <Sheet title="TAX INVOICE" onEdit={() => setError(null)}>
          <InvoiceCells
            preview={preview}
            numberError={check.taken ? "Already used" : undefined}
            onLink={(hit) => void linkSource(hit)}
          />
          <InvoiceGrid preview={preview} taxes={taxes} totals={totals} />
          <AmountInWords total={totals.total} />
        </Sheet>
        <SaveBar summary={summaryOf(preview, qty, total)} note={noteOf(preview, qty, check.taken)} error={error}>
          <Button variant="outline" onClick={() => router.history.back()} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} disabled={preview === null || check.taken}>
            <Save aria-hidden />
            Save invoice
          </Button>
        </SaveBar>
        <LeaveGuard
          unsaved={() => isChanged(form.getValues(), formDefaults(preview, todayIst()))}
          warningText="This invoice is not saved. If you leave now, what you typed is lost."
        />
      </div>
    </FormProvider>
  );
}

interface InvoiceFormProps {
  readonly dcId?: string | undefined;
  readonly poId?: string | undefined;
}

/** The sheet once its challan or order, if it has one, is read. */
function InvoiceSource({ dcId, poId, onPick }: Readonly<InvoiceFormProps & Pick<InvoiceFormViewProps, "onPick">>) {
  const fromDc = useQuery({
    ...apiQuery("invoice.previewDc", { params: { dcId: dcId ?? "" } }),
    enabled: dcId !== undefined,
  });
  const fromPo = useQuery({
    ...apiQuery("invoice.previewPo", { params: { poId: poId ?? "" } }),
    enabled: dcId === undefined && poId !== undefined,
  });
  const source = dcId ?? poId;
  const preview = dcId !== undefined ? fromDc : fromPo;
  if (source !== undefined && !preview.data) return <QueryState error={preview.error} />;
  return <InvoiceFormView preview={preview.data ?? null} onPick={onPick} />;
}

/** `/invoice/create` (SPEC-18 §2): from a DC (lines locked, INV-29) or a PO (any `qty > 0`, INV-31), or link one. */
export function InvoiceForm({ dcId, poId }: InvoiceFormProps) {
  const sheet = useSheetKey(dcId ?? poId);
  return <InvoiceSource key={sheet.key} dcId={dcId} poId={poId} onPick={sheet.keepFor} />;
}
