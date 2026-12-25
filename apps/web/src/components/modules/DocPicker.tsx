import type { RouteOutput } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useState } from "react";

import { apiQuery } from "../../lib/api.ts";
import { Autocomplete, type AutocompleteProps } from "../common/index.ts";

export type SearchHit = RouteOutput<"search.query">[number];

/** The cell around it names the field and its state (`SheetField`). */
type FieldProps = Pick<AutocompleteProps, "id" | "autoFocus" | "aria-describedby" | "aria-invalid">;

interface DocPickerProps extends FieldProps {
  /** The document types offered: POs for a DC, DCs and POs for an invoice. */
  readonly types: readonly ("po" | "dc")[];
  readonly placeholder: string;
  onLink(hit: SearchHit): void;
}

const KIND: Partial<Record<SearchHit["type"], string>> = { dc: "Challan", po: "Order" };

/**
 * The entry sheets' box to find an order or challan by its number: the global search's hits of `types`. Picking one
 * links it, as does Enter on a number that is typed in full.
 */
export function DocPicker({ types, placeholder, onLink, ...field }: Readonly<DocPickerProps>) {
  const [q, setQ] = useState("");
  const query = q.trim();
  const hits = useQuery({
    ...apiQuery("search.query", { query: { q: query, types: [...types] } }),
    enabled: query !== "",
  });
  // The search answers only hits of `types`.
  const found = hits.data ?? [];
  const options = found.map((hit) => ({
    value: hit.id,
    label: hit.number,
    subLabel: [KIND[hit.type], hit.party].filter(Boolean).join(" • "),
  }));

  const linkTyped = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || hits.isPlaceholderData) return;
    // Two documents may share a number (another year's challan): then the user picks.
    const [hit, another] = found.filter((h) => h.number.toLowerCase() === query.toLowerCase());
    if (hit && !another) onLink(hit);
  };

  return (
    <div className="w-full" onKeyDown={linkTyped}>
      <Autocomplete
        {...field}
        aria-label={placeholder}
        placeholder={placeholder}
        options={options}
        value=""
        loading={hits.isFetching}
        onSearch={setQ}
        onChange={(id) => {
          const hit = found.find((h) => h.id === id);
          if (hit) onLink(hit);
        }}
      />
    </div>
  );
}
