// Excel refuses a sheet whose settings are out of the file format's order ("We found a problem with some content"),
// while exceljs reads it back without complaint. So the order is checked in the sheet's XML.
import { strFromU8, unzipSync } from "fflate";

/** ECMA-376 §18.3.1.99 and §18.3.1.82: the children of `worksheet` and of `sheetPr`, in the order Excel requires. */
const ORDER = {
  worksheet:
    "sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF picture oleObjects controls webPublishItems tableParts extLst",
  sheetPr: "tabColor outlinePr pageSetUpPr",
};

/** The names of the direct children of the first `parent` element in `xml`. */
function childrenOf(xml: string, parent: string): string[] {
  const names: string[] = [];
  let depth = -1;
  for (const [, close, name = "", empty] of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    if (depth < 0) {
      if (name === parent && !close && !empty) depth = 0;
    } else if (close) {
      if (depth === 0) break;
      depth -= 1;
    } else {
      if (depth === 0) names.push(name);
      if (!empty) depth += 1;
    }
  }
  return names;
}

/** What is out of order in each sheet of these xlsx bytes; empty when Excel's order holds. */
export function outOfOrder(bytes: Uint8Array): string[] {
  return Object.entries(unzipSync(bytes, { filter: (f) => f.name.startsWith("xl/worksheets/sheet") })).flatMap(
    ([file, data]) =>
      Object.entries(ORDER).flatMap(([parent, order]) => {
        const names = childrenOf(strFromU8(data), parent);
        const places = names.map((name) => order.split(" ").indexOf(name));
        const right = places.every((place, i) => place >= 0 && place >= (places[i - 1] ?? 0));
        return right ? [] : [`${file} ${parent}: ${names.join(", ")}`];
      }),
  );
}
