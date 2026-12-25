import { deleteBlock, supplyProgressPct } from "@senstosales/domain";
import type { RouteOutput } from "@senstosales/schemas";
import { fmtDate, fmtMoney } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { apiQuery } from "../../../lib/api.ts";
import { DeliveryChallan, Edit, Invoice } from "../../../lib/icons.ts";
import { Badge, Button, PageHeader, QueryState } from "../../common/index.ts";
import { DeleteDocument } from "../document-parts.tsx";
import { DeviationsSection } from "./DeviationsSection.tsx";
import { LinkedDocs } from "./LinkedDocs.tsx";
import { PODetailInfo } from "./PODetailInfo.tsx";
import { PODetailItems } from "./PODetailItems.tsx";
import { PODetailLots } from "./PODetailLots.tsx";
import { StatusCell } from "./status.tsx";

type Detail = RouteOutput<"po.detail">;

const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** INV-35: why the order cannot be deleted, or `null` when it can be. */
function deleteBlockedReason({ dcs, invoices }: Detail["linked"]): string | null {
  if (deleteBlock("po", { dcs: dcs.length, invoices: invoices.length }) === null) return null;
  const parts = [
    dcs.length > 0 && counted(dcs.length, "challan"),
    invoices.length > 0 && counted(invoices.length, "invoice"),
  ].filter(Boolean);
  return `You cannot delete this order: it has ${parts.join(" and ")}.`;
}

function Subtitle({ po, items }: Readonly<Pick<Detail, "po" | "items">>) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <span>{fmtDate(po.poDate)}</span>
      <span>{counted(items.length, "item")}</span>
      <span>Value {po.poValue === null ? "—" : fmtMoney(po.poValue, { gemc: po.isGemc })}</span>
      {/* The larger of sent and received, over ordered (INV-73). */}
      <span>{supplyProgressPct(po)}% supplied</span>
      <StatusCell status={po.status} />
      {po.isGemc && (
        <Badge color="primary" size="sm">
          GEMC
        </Badge>
      )}
    </span>
  );
}

/** `/po/:id` (SPEC-16 §2): the order's items first, then what does not match, its documents, dates and details. */
export function PODetail({ id }: { readonly id: string }) {
  const detail = useQuery(apiQuery("po.detail", { params: { id } }));

  if (!detail.data) return <QueryState error={detail.error} />;

  const data = detail.data;
  const { po, items, linked } = data;
  const itemNo = (itemId: string) => items.find((i) => i.id === itemId)?.poItemNo.toString();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Purchase order ${po.poNumber}`}
        backTo="/po"
        subtitle={<Subtitle po={po} items={items} />}
        action={
          <>
            <Button variant="outline" asChild>
              <Link to="/po/create" search={{ id: po.id }}>
                <Edit aria-hidden />
                Change
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/invoice/create" search={{ po: po.id }}>
                <Invoice aria-hidden />
                Make invoice
              </Link>
            </Button>
            <Button asChild>
              <Link to="/dc/create" search={{ po: po.id }}>
                <DeliveryChallan aria-hidden />
                Make challan
              </Link>
            </Button>
          </>
        }
      />
      <PODetailItems detail={data} />
      <DeviationsSection flags={data.flags} itemNo={itemNo} />
      <LinkedDocs linked={linked} />
      <PODetailLots detail={data} />
      <PODetailInfo po={po} />
      <DeleteDocument
        kind="order"
        id={po.id}
        number={po.poNumber}
        warning="The order and all its items will be deleted. You cannot undo this."
        blocked={deleteBlockedReason(linked)}
      />
    </div>
  );
}
