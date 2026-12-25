import { sumQty } from "@senstosales/domain";
import { fmtMoney, fmtQty } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormProvider, useForm, useFormContext } from "react-hook-form";

import { useNumberCheck } from "../../../hooks/useNumberCheck.ts";
import { api, apiQuery, useMarkStale } from "../../../lib/api.ts";
import { Save } from "../../../lib/icons.ts";
import { Button, PageHeader, QueryState, SaveBar, Sheet } from "../../common/index.ts";
import { dcCreateBody, type DcFormValues, defaultsOf, type Dispatchable } from "./dc-form.ts";
import { ChallanCells, DispatchGrid, lineValues, RemarkLines } from "./DCSheet.tsx";

/** What is on the sheet in one line: how much of how many items, and any item typed over what is left. */
function useSummary(data: Dispatchable | null) {
  const { watch } = useFormContext<DcFormValues>();
  const qty = watch("qty");
  const items = data?.items ?? [];
  const total = fmtMoney(lineValues(items, qty).total, { gemc: data?.po.isGemc ?? false });
  const filled = qty.filter((q) => q > 0).length;
  const over = items.filter((item, i) => (qty[i] ?? 0) > item.balanceQty).map((item) => item.poItemNo);
  return {
    total,
    text: `Sending ${fmtQty(sumQty(qty))} in ${filled} of ${items.length} items. Value ${total}`,
    // Allowed (INV-32): the PO then shows a flag.
    note: over.length === 0 ? null : `More than what is left: item ${over.join(", ")}. You can still save.`,
  };
}

/** Puts what is left of every item in its quantity cell. */
function FillAllButton({ data }: { readonly data: Dispatchable | null }) {
  const { setValue } = useFormContext<DcFormValues>();
  const fill = () =>
    setValue(
      "qty",
      (data?.items ?? []).map((item) => (item.balanceQty > 0 ? item.balanceQty : sumQty([]))),
    );
  return (
    <Button variant="outline" disabled={data === null} onClick={fill}>
      Send everything left
    </Button>
  );
}

function DCSheetForm({ data }: { readonly data: Dispatchable | null }) {
  const navigate = useNavigate();
  const router = useRouter();
  const markStale = useMarkStale();
  const { watch, getValues, setFocus } = useFormContext<DcFormValues>();
  const [number, dcDate] = watch(["number", "dcDate"]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const check = useNumberCheck("dc.numberCheck", number, dcDate);
  const { total, text, note } = useSummary(data);

  async function save() {
    if (data === null) return;
    const body = dcCreateBody(data, getValues());
    if (body.error !== undefined) {
      setError(body.error);
      setFocus(body.field);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const dc = await api.request("dc.create", { body });
      markStale("dc", "po");
      void navigate({ to: "/dc/$id", params: { id: dc.id } });
    } catch (e) {
      // A taken `(number, FY)` is a 409 that names both (INV-22).
      check.refused(e, { number: body.number, date: body.dcDate });
      setError(e instanceof Error ? e.message : "The challan could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="New delivery challan"
        subtitle="Type in the yellow cells, as in Excel."
        onBack={() => router.history.back()}
        action={<FillAllButton data={data} />}
      />
      <Sheet title="DELIVERY CHALLAN" heading={data?.defaults.supplierName} onEdit={() => setError(null)}>
        <ChallanCells data={data} numberError={check.taken ? "Already used" : undefined} />
        <DispatchGrid data={data} />
        <RemarkLines total={total} />
      </Sheet>
      <SaveBar summary={data === null ? "Type the order number to begin." : text} note={note} error={error}>
        <Button variant="outline" onClick={() => router.history.back()} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={() => void save()} loading={saving} disabled={data === null || check.taken}>
          <Save aria-hidden />
          Save challan
        </Button>
      </SaveBar>
    </div>
  );
}

function DCFormView({ data }: { readonly data: Dispatchable | null }) {
  const form = useForm<DcFormValues>({ defaultValues: defaultsOf(data) });
  return (
    <FormProvider {...form}>
      <DCSheetForm data={data} />
    </FormProvider>
  );
}

/** `/dc/create` (SPEC-18 §2): find the order, type the DC number (no suggestion, INV-27) and any quantities. */
export function DCForm({ poId }: { readonly poId?: string | undefined }) {
  const dispatchable = useQuery({
    ...apiQuery("dc.dispatchable", { params: { poId: poId ?? "" } }),
    enabled: poId !== undefined,
  });
  if (poId === undefined) return <DCFormView data={null} />;
  if (!dispatchable.data) return <QueryState error={dispatchable.error} />;
  return <DCFormView key={poId} data={dispatchable.data} />;
}
