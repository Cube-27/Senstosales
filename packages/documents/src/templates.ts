// The de-branded DC, invoice and GC templates (SPEC-12 §4.1), embedded at build time so loading them needs no
// filesystem (C12). Supplier identity cells hold `{supplier.<field>}` placeholders for the builders to fill.
import ExcelJS from "exceljs";

import { TEMPLATES_BASE64 } from "./templates.generated.ts";

export type TemplateName = keyof typeof TEMPLATES_BASE64;

const decoded = new Map<TemplateName, Uint8Array<ArrayBuffer>>();

/** A fresh copy of the template's xlsx bytes, decoded once per template. */
export function templateBytes(name: TemplateName): Uint8Array<ArrayBuffer> {
  let bytes = decoded.get(name);
  if (!bytes) {
    bytes = Uint8Array.from(atob(TEMPLATES_BASE64[name]), (char) => char.codePointAt(0) ?? 0);
    decoded.set(name, bytes);
  }
  return bytes.slice();
}

/** The template as a workbook to fill, with its first sheet, the one that prints. */
export async function openTemplate(name: TemplateName): Promise<{ wb: ExcelJS.Workbook; ws: ExcelJS.Worksheet }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(templateBytes(name).buffer);
  const ws = wb.getWorksheet("Sheet1");
  if (!ws) throw new Error(`The ${name} template has no Sheet1`);
  // exceljs writes the outline settings after the fit-to-page one, and Excel refuses a file in that order. The
  // templates' outline settings are Excel's defaults and no row is grouped, so leaving them out changes nothing.
  Reflect.deleteProperty(ws.properties, "outlineProperties");
  return { wb, ws };
}
