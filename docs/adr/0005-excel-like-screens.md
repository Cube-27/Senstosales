# ADR 0005 — Excel-like entry screens and one plain text system

- Status: accepted · Date: 2026-12-25 · Architecture: §12.2, C7, A-29, INV-66, INV-67

## Context

C7 froze the screens because they imitate the Excel sheets the user works in. In a demo the user did not adopt the
app: "he felt excel was easier" (owner, 2026-12-25). The owner asked for a design upgrade of fonts, screens and data
entry, and repeated that the Excel output is needed "exactly as it is".

The carried-over styles had three typefaces, about 30 text roles (several with identical values), uppercase 12px
labels, and about 100 tokens nothing used.

## Decision

1. Entry screens are a `Sheet`: the printed document's layout with cells to type in, Excel's keys and paste from
   Excel. New tokens `--sheet-line`, `--sheet-head`, `--sheet-input` and `--sheet-select`, in both themes.
2. One face, Inter (OFL-1.1), replaces Public Sans, Bricolage Grotesque and JetBrains Mono. Sheets use Arial
   (`--font-document`), the documents' own face.
3. Role classes keep their names and share a small set of values. Nothing is uppercase, nothing is under 12px, text
   and inputs are 15px and controls 36px high.
4. A lighter ground (`#f5f4f2`), sunken surface (`#eceae6`) and border (`#dcd9d3`). Text colours are unchanged, so
   contrast against the lighter surfaces rises.
5. Dark mode loses its decorative gradients. Unused tokens and classes are removed.
6. Dates show as DD/MM/YYYY in date fields too, as everywhere else.

## Consequences

The CSV and Excel files are untouched; their golden tests stay as they are and must pass unchanged.
