import { type Qty, sumQty } from "@senstosales/domain";
import { fmtMoney, fmtQty } from "@senstosales/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormProvider, useForm, useFormContext } from "react-hook-form";

import { useNumberCheck } from "../../../hooks/useNumberCheck.ts";
import { usePick } from "../../../hooks/usePick.ts";
import { useSheetKey } from "../../../hooks/useSheetKey.ts";
import { api, apiQuery, useMarkStale } from "../../../lib/api.ts";
import { mergeDefaults } from "../../../lib/form-defaults.ts";
import { Save } from "../../../lib/icons.ts";
import { Button, LeaveGuard, PageHeader, QueryState, SaveBar, Sheet } from "../../common/index.ts";
import type { SearchHit } from "../DocPicker.tsx";
import { dcCreateBody, type DcFormValues, defaultsOf, type Dispatchable, isTyped } from "./dc-form.ts";
import { ChallanCells, DispatchGrid, lineValues, RemarkLines } from "./DCSheet.tsx";

/** Something to look at in the save bar: a number that is taken, else items over what is left. */
function noteOf(items: Dispatchable["items"], qty: readonly Qty[], taken: boolean): string | null {
  if (taken) return "This challan number is already used. Type another number.";
  const over = items.filter((item, i) => (qty[i] ?? 0) > item.balanceQty).map((item) => item.poItemNo);
  // Allowed (INV-32): the PO then shows a flag.
  return over.length === 0 ? null : `More than what is left: item ${over.join(", ")}. You can still save.`;
}

/** What is on the sheet in one line, how much of how many items, and what to look at. */
function useSummary(data: Dispatchable | null, taken: boolean) {
  const { watch } = useFormContext<DcFormValues>();
  const qty = watch("qty");
  const items = data?.items ?? [];
  const total = fmtMoney(lineValues(items, qty).total, { gemc: data?.po.isGemc ?? false });
  const filled = qty.filter((q) => q > 0).length;
  return {
    total,
    text: `Sending ${fmtQty(sumQty(qty))} in ${filled} of ${items.length} items. Value ${total}`,
    note: noteOf(items, qty, taken),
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

interface DCSheetFormProps {
  readonly data: Dispatchable | null;
  /** The picked order is about to be in the address: this sheet stays. */
  onPick(poId: string): void;
}

function DCSheetForm({ data, onPick }: Readonly<DCSheetFormProps>) {
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const markStale = useMarkStale();
  const { watch, getValues, reset, setFocus } = useFormContext<DcFormValues>();
  const [number, dcDate] = watch(["number", "dcDate"]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const check = useNumberCheck("dc.numberCheck", number, dcDate);
  const { total, text, note } = useSummary(data, check.taken);
  const pick = usePick();

  /** Fills the sheet from the picked order, but for what is typed already, and goes on to the challan number. */
  async function linkOrder({ id }: SearchHit) {
    const wanted = pick.begin();
    setError(null);
    try {
      const order = await queryClient.fetchQuery(apiQuery("dc.dispatchable", { params: { poId: id } }));
      if (!wanted()) return;
      reset(mergeDefaults(getValues(), defaultsOf(null), defaultsOf(order)), { keepFieldsRef: true });
      onPick(id);
      setFocus("number");
      // In place of the empty sheet, so Back and Cancel leave in one step.
      void navigate({ to: "/dc/create", search: { po: id }, replace: true, ignoreBlocker: true });
    } catch (e) {
      if (wanted()) setError(e instanceof Error ? e.message : "The order could not be opened. Try again.");
    }
  }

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
      void navigate({ to: "/dc/$id", params: { id: dc.id }, ignoreBlocker: true });
    } catch (e) {
      // A taken `(number, FY)` is a 409 that names both (INV-22).
      check.refused(e, { number: body.number, date: body.dcDate });
      setError(e instanceof Error ? e.message : "The challan could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={pick.sheet} className="flex flex-col gap-4">
      <PageHeader
        title="New delivery challan"
        subtitle="Type in the yellow cells, as in Excel."
        onBack={() => router.history.back()}
        action={<FillAllButton data={data} />}
      />
      {/* The supplier's line is kept while it is empty, so picking the order moves nothing (C8). */}
      <Sheet title="DELIVERY CHALLAN" heading={data?.defaults.supplierName || "\u00A0"} onEdit={() => setError(null)}>
        <ChallanCells
          data={data}
          numberError={check.taken ? "Already used" : undefined}
          onLink={(hit) => void linkOrder(hit)}
        />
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
      <LeaveGuard
        unsaved={() => isTyped(getValues(), data)}
        warningText="This challan is not saved. If you leave now, what you typed is lost."
      />
    </div>
  );
}

function DCFormView({ data, onPick }: Readonly<DCSheetFormProps>) {
  const form = useForm<DcFormValues>({ defaultValues: defaultsOf(data) });
  return (
    <FormProvider {...form}>
      <DCSheetForm data={data} onPick={onPick} />
    </FormProvider>
  );
}

interface DCFormProps {
  readonly poId?: string | undefined;
}

/** The sheet once its order, if it has one, is read. */
function DCOrder({ poId, onPick }: Readonly<DCFormProps & Pick<DCSheetFormProps, "onPick">>) {
  const dispatchable = useQuery({
    ...apiQuery("dc.dispatchable", { params: { poId: poId ?? "" } }),
    enabled: poId !== undefined,
  });
  if (poId !== undefined && !dispatchable.data) return <QueryState error={dispatchable.error} />;
  return <DCFormView data={dispatchable.data ?? null} onPick={onPick} />;
}

/** `/dc/create` (SPEC-18 §2): find the order, type the DC number (no suggestion, INV-27) and any quantities. */
export function DCForm({ poId }: DCFormProps) {
  const sheet = useSheetKey(poId);
  return <DCOrder key={sheet.key} poId={poId} onPick={sheet.keepFor} />;
}
