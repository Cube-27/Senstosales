import { fmtInstantDate, fmtInstantDateTime } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { apiQuery } from "../../../lib/api.ts";
import { searchText } from "../../../lib/search.ts";
import { cn } from "../../../lib/cn.ts";
import { Refresh, X } from "../../../lib/icons.ts";
import {
  Badge,
  Button,
  Checkbox,
  type Column,
  DataTable,
  ListToolbar,
  PageHeader,
  tableQuery,
} from "../../common/index.ts";
import { documentOf, type FlagRow, mismatchName, whatIsWrong, whatToDo } from "./issue.ts";
import { ResolveDialog } from "./ResolveDialog.tsx";
import type { DeviationsSearch } from "./search.ts";

function DocumentCell({ flag }: { readonly flag: FlagRow }) {
  const doc = documentOf(flag);
  if (doc === null) return "—";
  return (
    <Link to={doc.to} params={{ id: doc.id }} className="role-reference-link">
      {doc.text}
    </Link>
  );
}

/**
 * The pixel columns take 688px, which leaves the sentence 392px of the 1080px at 1366 wide, with its full text in the
 * title: numbers and dates show whole.
 */
function columns(onCheck: (flag: FlagRow) => void): Column<FlagRow>[] {
  return [
    {
      key: "type",
      header: "Mismatch",
      width: "156px",
      title: (f) => mismatchName(f.type),
      render: (f) => <Badge color="warning">{mismatchName(f.type)}</Badge>,
    },
    {
      key: "issue",
      header: "What is wrong, and what to do",
      width: "auto",
      minWidth: 392,
      title: (f) => `${whatIsWrong(f)} ${whatToDo(f)}`,
      render: (f) => (
        <>
          <span className="block truncate role-table-cell">{whatIsWrong(f)}</span>
          {/* A label's line height, so the two lines fit the row. */}
          <span className="block truncate role-field-label">{whatToDo(f)}</span>
        </>
      ),
    },
    {
      key: "poNumber",
      header: "Order",
      width: "116px",
      title: (f) => f.poNumber,
      render: (f) => (
        <Link to="/po/$id" params={{ id: f.poId }} className="role-reference-link">
          {f.poNumber}
        </Link>
      ),
    },
    { key: "document", header: "Document", width: "144px", render: (f) => <DocumentCell flag={f} /> },
    {
      key: "openedAt",
      header: "Found on",
      width: "108px",
      title: (f) => fmtInstantDateTime(f.openedAt),
      render: (f) => fmtInstantDate(f.openedAt),
    },
    {
      key: "check",
      header: "",
      width: "164px",
      align: "right",
      render: (f) =>
        f.status === "open" ? (
          <Button variant="outline" size="sm" onClick={() => onCheck(f)}>
            Mark as checked
          </Button>
        ) : (
          <Badge color="success">Checked</Badge>
        ),
    },
  ];
}

/**
 * `/deviations` (SPEC-17 §2): the reconciliation flags, open ones unless Show checked is ticked, each saying in plain
 * words what is wrong and what to do (INV-58), with links to its order and document, and Mark as checked (acknowledge, INV-59).
 */
export function DeviationsList() {
  const list = useListSearch<DeviationsSearch>();
  const { search, setFilters } = list;
  const query = {
    page: search.page,
    pageSize: search.pageSize,
    dir: search.dir,
    q: searchText(search.q),
    type: search.type,
    poId: search.poId,
    status: search.resolved ? undefined : ("open" as const),
  };
  const flags = useQuery(apiQuery("flags.list", { query }));
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const [checking, setChecking] = useState<FlagRow | null>(null);
  const cols = useMemo(() => columns(setChecking), []);
  const narrowed = [search.q, search.type, search.poId].some((filter) => filter !== undefined);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Mismatches"
        subtitle="Which numbers do not agree? Check each one, then mark it as checked. That changes no order, challan or invoice."
      />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search order or receipt number" }}>
          <label className="flex items-center gap-2 whitespace-nowrap role-body-text-sm">
            <Checkbox
              checked={search.resolved === true}
              onCheckedChange={(checked) => setFilters({ resolved: checked === true || undefined })}
              className="size-4"
            />
            Show checked
          </label>
          <Button variant="outline" size="sm" onClick={() => void flags.refetch()}>
            <Refresh className={cn(flags.isFetching && "animate-spin")} aria-hidden />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!narrowed && search.resolved === undefined}
            // A link from another screen narrows the list by order or type, which only this button undoes.
            onClick={() => setFilters({ q: undefined, resolved: undefined, type: undefined, poId: undefined })}
          >
            <X aria-hidden />
            Clear
          </Button>
        </ListToolbar>
        <DataTable
          columns={cols}
          rows={flags.data?.items}
          {...tableQuery(flags)}
          {...list.table}
          emptyText={
            narrowed ? "Nothing matches. Press Clear to see every mismatch." : "No mismatches. All numbers agree."
          }
          rowHighlight={(f) => f.status === "open"}
        />
      </div>
      <ResolveDialog flag={checking} onClose={() => setChecking(null)} />
    </div>
  );
}
