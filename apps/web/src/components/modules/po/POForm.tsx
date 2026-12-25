import { gemcNumberOf, isGstInRate } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";
import { fmtCount, fmtMoney } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";

import { api, apiQuery, useInvalidate } from "../../../lib/api.ts";
import { isChanged } from "../../../lib/form-defaults.ts";
import { Save } from "../../../lib/icons.ts";
import { todayIst } from "../../../lib/today.ts";
import { Button, LeaveGuard, PageHeader, QueryState, SaveBar, Sheet } from "../../common/index.ts";
import { emptyForm, formBody, formError, formFromDetail, formTotal, type FormValues, usedItems } from "./po-form.ts";
import { ItemGrid, OrderCells, OrderFoot } from "./POSheet.tsx";

type Detail = RouteOutput<"po.detail">;

const GEMC_NOTE = "GEMC order: type each rate with GST included. The rate without GST is what gets saved.";

interface POFormProps {
  /** The PO to edit; a new PO when absent. */
  readonly detail?: Detail | undefined;
}

/**
 * `/po/create` (SPEC-16 §2): the manual PO sheet, for a new PO or, from the PO page, a stored one. A GEMC PO's rates
 * are typed GST-inclusive and the API stores the net (INV-20).
 */
function POFormView({ detail }: POFormProps) {
  const navigate = useNavigate();
  const router = useRouter();
  const invalidate = useInvalidate();
  const storedItemNos = detail?.items.map((i) => i.poItemNo) ?? [];
  const start = detail ? formFromDetail(detail) : emptyForm(todayIst());
  const form = useForm<FormValues>({ defaultValues: start });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const values = form.watch();
  const used = usedItems(values.items, storedItemNos);
  const total = formTotal(used);
  const gemc = isGstInRate(gemcNumberOf(values.gemcNumber, values.remarks), values.remarks);

  /** Rows left empty are not work to lose. */
  const withoutEmptyRows = (v: FormValues) => ({ ...v, items: usedItems(v.items, storedItemNos) });

  async function save() {
    const typed = form.getValues();
    const problem = formError(typed, storedItemNos);
    setError(problem?.message ?? null);
    if (problem !== null) {
      form.setFocus(problem.field);
      return;
    }
    setSaving(true);
    try {
      const body = formBody({ ...typed, items: usedItems(typed.items, storedItemNos) }, detail?.po);
      const po = detail
        ? await api.request("po.update", {
            params: { id: detail.po.id },
            body: { ...body, version: detail.po.version },
          })
        : await api.request("po.create", { body });
      await invalidate("po");
      void navigate({ to: "/po/$id", params: { id: po.id }, ignoreBlocker: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The order could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormProvider {...form}>
      <div className="flex flex-col gap-4">
        <PageHeader
          title={detail ? "Change purchase order" : "New purchase order"}
          subtitle="Type in the yellow cells, or paste the items from Excel."
          onBack={() => router.history.back()}
        />
        <Sheet title="PURCHASE ORDER" onEdit={() => setError(null)}>
          <OrderCells />
          <ItemGrid storedItemNos={storedItemNos} total={total} gemc={gemc} />
          <OrderFoot />
        </Sheet>
        <SaveBar
          summary={`Order for ${fmtCount(used.length)} ${used.length === 1 ? "item" : "items"}. Total ${fmtMoney(total, { gemc })}`}
          note={gemc ? GEMC_NOTE : null}
          error={error}
        >
          <Button variant="outline" onClick={() => router.history.back()} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            <Save aria-hidden />
            Save order
          </Button>
        </SaveBar>
        <LeaveGuard
          unsaved={() => isChanged(withoutEmptyRows(form.getValues()), withoutEmptyRows(start))}
          warningText="This order is not saved. If you leave now, what you typed is lost."
        />
      </div>
    </FormProvider>
  );
}

/** The form for a new PO, or for the PO `id` once it has loaded. */
export function POForm({ id }: { readonly id?: string | undefined }) {
  const detail = useQuery({ ...apiQuery("po.detail", { params: { id: id ?? "" } }), enabled: id !== undefined });
  if (id === undefined) return <POFormView />;
  if (!detail.data) return <QueryState error={detail.error} />;
  return <POFormView key={detail.data.po.version} detail={detail.data} />;
}
