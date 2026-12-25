import { useState } from "react";

/**
 * The key of a new sheet made from `source`, the document in the address. Another source is another sheet, except the
 * one picked on the sheet itself: `keepFor` names it before the address changes, and what was typed stays.
 */
export function useSheetKey(source: string | undefined) {
  const [sheet, setSheet] = useState({ source, picked: null as string | null, key: 0 });
  if (source !== sheet.source) {
    setSheet({ source, picked: null, key: source === sheet.picked ? sheet.key : sheet.key + 1 });
  }
  return { key: sheet.key, keepFor: (picked: string) => setSheet((s) => ({ ...s, picked })) };
}
