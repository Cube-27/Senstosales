# Design system

How SenstoSales looks and reads. `apps/web/src/styles/globals.css` holds the tokens and `role-*` text styles, and
`apps/web/src/components/common` the shared components; this file says how to use them. Tokens change only through an
ADR ([0004](adr/0004-globals-css-token-fixes.md), [0005](adr/0005-excel-like-screens.md)).

## Who it is for

One data-entry person who works in Excel today, reads simple English, and is not used to business software. They
turned the first version down because Excel felt easier (owner, 2026-12-25). So every screen is judged by one
question: is this easier than doing the same job in Excel?

## Rules for every screen

1. **One job or one question.** An entry screen fills in one document. A list finds one. A report answers one plain
   question, written as its title or subtitle ("What is still to be sent?").
2. **Work first.** What the user came to do is on screen at 1366×768 without scrolling. Totals and history come after.
3. **Plain words.** Use the word list below. No abbreviations in headings unless they are printed on the document.
4. **One main button**, named for what it does ("Save challan", not "Submit"). Every other button is outlined or
   plain. An icon never stands alone: it has a word beside it. (Exceptions: a row's calendar
   or close button, and the header's light and dark switch.)
5. **Never cut a number, date or code.** A column is wide enough for the longest one. Only names and descriptions may
   end in "…", with the full text in the title.
6. **No pop-up to confirm saving.** Show what will be saved in the save bar. Ask only before something is deleted or
   cannot be undone.
7. **Say what to do next.** An error says what to type or press, beside the place to do it. An empty list says why it
   is empty and offers the button that fills it. A disabled button has its reason in words next to it.
8. **Nothing jumps** (C8): messages, loading and empty states keep the space they use.
9. **Same thing, same place, same word** on every screen.

## Entry screens: the sheet

New challans, invoices and orders are typed into a `Sheet`: the printed document's own layout, on screen.

- Same order, labels and position as the Excel file the app produces, in the same face (Arial). The exported file
  never changes (C7).
- Yellow cells (`sheet-input`) are typed in; white cells are read; grey cells are labels and headings.
- Every input carries `sheetCell(row, col)`: Enter and the arrows move as in Excel, and a block copied from Excel
  pastes over the grid.
- What the app already knows is filled in. Numbers it works out update as the user types.
- `SaveBar` stays at the foot: one line on what will be saved, a warning that does not block, and the buttons.
- Labels sit in the cell to the left (`SheetField`), not above.

Dialogs that change a few fields use `FormField`, labels above.

## Lists

- Title, then one row with search and filters, then the table. No figures above it unless they are the reason to open
  the page.
- The first column is the document number, as a link. At most eight columns, all visible at 1366 wide without
  scrolling sideways; the rest is on the document's page.
- Row actions are words ("Make invoice"), at the end of the row, at most one per row; the others are on the page.
- A status is a word in a `StatusBadge`. Colour never carries the meaning alone.

## Reports and Home

- Lead with the answer: a short sentence or at most four figures, each with a plain label and, where it helps, what
  to do about it. Then the table behind it.
- Home lists the work that is waiting, one row per job with its button. Figures come below.
- Charts are plain bars, labelled with their values. No gauges, rings, funnels or decorative graphics.

## The assistant

- One **Ask** button at the right end of the header, on every screen. The panel lies over the right side of the page: nothing moves, and a
  record opened from an answer can be read beside it. **Full screen** gives wide tables the whole page beside the sidebar; opening a record
  goes back to the side.
- An answer starts with one short sentence that holds the figure. A list or a comparison is a table or plain bars under
  it, with an Excel button. An order, challan or invoice in a table opens when clicked.
- While it works it says what it is looking at ("Looking through orders"). When it fails it says why and offers Try again.
- Speaking starts and ends with a press, and what was heard is shown as the question, so a wrong number is seen.

## Word list

| Use                          | Not                                                   |
| ---------------------------- | ----------------------------------------------------- |
| Home                         | Dashboard                                             |
| Purchase order, order        | PO (except "PO No." on a document)                    |
| Delivery challan, challan    | DC, shipment, active shipments (except on a document) |
| Store receipt (SRV)          | Store Receipt Voucher, receipt voucher                |
| Mismatch                     | Deviation, discrepancy, flag                          |
| History                      | Audit log, ledger, audit trail                        |
| Get from BHEL                | Ingest, sync, supply chain ingestion                  |
| Add files, Upload            | Ingest, import                                        |
| Ordered, Sent, Left to send  | ORD, DSP, dispatched, balance, pending quantity       |
| Received, Accepted, Rejected | RCD, ACC, REJ                                         |
| Make challan, Make invoice   | Create, generate, new DC                              |
| Save, Change, Delete         | Submit, commit, update, edit, purge                   |
| Log in, Log out              | Authenticate, session established, local access       |
| Backup, Bring back a backup  | Restore point, snapshot, restore                      |
| Ask, assistant               | AI, agent, bot, chat, prompt                          |
| Late, days late              | Overdue, slippage                                     |

Sentence case everywhere; the only capitals are the titles printed on the documents. Short sentences. No "please",
"successfully", "session", "record", "entity" or "system". Say "you", never "user".

## Look

- **Type:** Inter for the app, Arial inside a sheet, tabular figures. Text styles are the `role-*` classes only:
  page title 22, section title 17, text and inputs 15, tables 14, labels and help 13, tags 12. Nothing smaller,
  nothing uppercase, two inks (primary, secondary).
- **Colour:** white surfaces on a warm light ground. Blue is the main action, links and the current page. Green, amber
  and red mean done, look at this, and wrong; never decoration. Excel green marks the selected cell and Excel buttons.
- **Space:** 4, 8, 12, 16, 24, 32. 24 around the page, 16 between blocks, 12 inside a control row. Controls are 36
  high, table rows 40.
- **Shape:** 4 radius on controls, 6 on panels, none inside a sheet. One border or one surface step, not both plus a
  shadow; shadows only on things that float.
- **Dark mode** uses the same tokens. No `dark:` colour fixes.
- **Motion:** 150 ms colour changes only.
