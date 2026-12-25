// What an answer shows under its sentence (A-30): the app's own figures as a table or labelled bars, then its files. Every figure
// arrives formatted from the API, so nothing here can differ from the screens (INV-122).
import { fmtCount } from "@senstosales/schemas/formatters";
import { Link } from "@tanstack/react-router";

import { cn } from "../../../lib/cn.ts";
import { FileDown } from "../../../lib/icons.ts";
import { ExcelButton } from "../../common/index.ts";
import { recordLink } from "./links.ts";
import type { Answer, OfferedFile } from "./useConversation.ts";

type Block = Answer["blocks"][number];
type TableBlock = Extract<Block, { kind: "table" }>;
type BarsBlock = Extract<Block, { kind: "bars" }>;
type TableRow = TableBlock["rows"][number];

const CELL = "border-b border-border-subtle px-2 py-2 align-top role-table-cell";

type CellsProps = { row: TableRow; columns: TableBlock["columns"]; onOpen: () => void };

function Cells({ row: { cells, opens }, columns, onOpen }: Readonly<CellsProps>) {
  // The first cell with text names the record, so it is the link.
  const linked = opens === null ? -1 : cells.findIndex((cell) => cell !== "");
  return cells.map((cell, at) => (
    <td key={at} className={cn(CELL, columns[at]?.numeric && "whitespace-nowrap text-right tabular-nums")}>
      {at === linked && opens !== null ? (
        <Link {...recordLink(opens)} onClick={onOpen} className="role-reference-link">
          {cell}
        </Link>
      ) : (
        cell
      )}
    </td>
  ));
}

function ResultTable({ title, columns, rows, onOpen }: Readonly<TableBlock & { onOpen: () => void }>) {
  return (
    <section
      aria-label={`${title}, rows`}
      // Focusable, so the rows can be scrolled from the keyboard.
      tabIndex={0}
      className="max-h-96 overflow-auto rounded-md border border-border"
    >
      <table aria-label={title} className="w-full border-collapse">
        <thead className="sticky top-0 bg-surface-sunken">
          <tr>
            {columns.map(({ label, numeric }, at) => (
              <th key={at} scope="col" className={cn("px-2 py-2 text-left role-table-header", numeric && "text-right")}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={at}>
              <Cells row={row} columns={columns} onOpen={onOpen} />
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Bars({ title, bars }: BarsBlock) {
  return (
    <ul aria-label={title} className="space-y-3 rounded-md border border-border p-3">
      {bars.map(({ label, value, percent }, at) => (
        <li key={at}>
          <div className="flex justify-between gap-3 role-body-text-sm">
            <span className="min-w-0 break-words">{label}</span>
            <span className="shrink-0 tabular-nums">{value}</span>
          </div>
          <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-surface-sunken">
            <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const shownOf = (block: Block): number => (block.kind === "table" ? block.rows.length : block.bars.length);

interface ViewProps {
  downloading: boolean;
  onDownload: (file: OfferedFile) => void;
  /** Runs when a record in a table is clicked. */
  onOpen: () => void;
}

/** One figure block: its title with an Excel button, the figures, and how many are left out. */
function BlockView({ block, downloading, onDownload, onOpen }: Readonly<ViewProps & { block: Block }>) {
  const { title, total } = block;
  const shown = shownOf(block);
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 role-field-label">{title}</h3>
        <ExcelButton
          disabled={downloading}
          onClick={() => onDownload({ file: "result", id: block.resultId, label: title })}
        >
          <FileDown aria-hidden />
          Excel
        </ExcelButton>
      </div>
      {block.kind === "table" ? <ResultTable {...block} onOpen={onOpen} /> : <Bars {...block} />}
      {shown < total && (
        <p className="role-helper-text">
          First {fmtCount(shown)} of {fmtCount(total)}. The Excel file has all of them.
        </p>
      )}
    </section>
  );
}

export function AnswerView({ answer, ...view }: Readonly<ViewProps & { answer: Answer }>) {
  const { downloading, onDownload } = view;
  if (answer.blocks.length + answer.files.length === 0) return null;
  return (
    <div className="space-y-3">
      {answer.blocks.map((block, at) => (
        <BlockView key={at} block={block} {...view} />
      ))}
      {answer.files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {answer.files.map((file) => (
            <ExcelButton key={file.label} disabled={downloading} onClick={() => onDownload(file)}>
              <FileDown aria-hidden />
              {file.label}
            </ExcelButton>
          ))}
        </div>
      )}
    </div>
  );
}
