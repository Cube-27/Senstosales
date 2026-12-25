import { fmtInstantDateTime } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useListSearch } from "../../../hooks/useListSearch.ts";
import { useSearchText } from "../../../hooks/useSearchText.ts";
import { apiQuery } from "../../../lib/api.ts";
import { searchText } from "../../../lib/search.ts";
import {
  Button,
  type Column,
  DataTable,
  ListToolbar,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  tableQuery,
} from "../../common/index.ts";
import { type AuditRow, sentenceOf } from "./describe.ts";
import { LogDetailDialog } from "./LogDetailDialog.tsx";
import { MODULES, moduleOf } from "./modules.ts";
import type { LedgerSearch } from "./search.ts";

/** The About select's value for no filter (Radix Select takes no empty value). */
const ALL = "ALL";

const COLUMNS: Column<AuditRow>[] = [
  { key: "at", header: "When", width: "210px", sortable: true, render: (r) => fmtInstantDateTime(r.at) },
  {
    key: "action",
    header: "What happened",
    width: "auto",
    minWidth: 320,
    sortable: true,
    title: sentenceOf,
    render: sentenceOf,
  },
  { key: "entityType", header: "About", width: "160px", render: (r) => moduleOf(r.entityType) },
  {
    key: "view",
    header: "",
    width: "120px",
    align: "right",
    // The row's own click opens the details.
    render: () => (
      <Button variant="outline" size="sm">
        Details
      </Button>
    ),
  },
];

/**
 * `/system/ledger` (SPEC-17 §2): the audit log, newest first, each row a sentence of what was done, filtered by what it
 * is about and search text, with its details on demand. Read-only: no reset, delete or prune control (INV-83).
 */
export function LedgerList() {
  const list = useListSearch<LedgerSearch>();
  const { search, setFilters } = list;
  const query = {
    page: search.page,
    pageSize: search.pageSize,
    sort: search.sort,
    dir: search.dir,
    q: searchText(search.q),
    entityType: search.entityType,
  };
  const entries = useQuery(apiQuery("audit.list", { query }));
  const searchBox = useSearchText(search.q, (q) => setFilters({ q }));
  const [viewing, setViewing] = useState<AuditRow | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="History" subtitle="What was done, and when? The newest is on top." />
      <div className="overflow-hidden rounded-md border border-border bg-surface">
        <ListToolbar search={{ ...searchBox, placeholder: "Search history" }}>
          <span id="about" className="role-field-label">
            About
          </span>
          <Select
            value={search.entityType ?? ALL}
            onValueChange={(v) => setFilters({ entityType: v === ALL ? undefined : v })}
          >
            <SelectTrigger aria-labelledby="about" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everything</SelectItem>
              {Object.entries(MODULES).map(([type, label]) => (
                <SelectItem key={type} value={type}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </ListToolbar>
        <DataTable
          columns={COLUMNS}
          rows={entries.data?.items}
          {...tableQuery(entries)}
          {...list.table}
          // The API searches the stored codes, not the numbers or words on screen.
          emptyText={query.q ? "Nothing found. Empty the search box and choose from About." : "Nothing here yet."}
          onRowClick={setViewing}
        />
      </div>
      <LogDetailDialog entry={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}
