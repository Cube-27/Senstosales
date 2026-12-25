import { useRef } from "react";

/**
 * For a document picked on a sheet whose details are still loading. `begin` marks the newest pick and returns whether
 * it is still wanted: not once another is picked, nor once the sheet (the element with `sheet`) is left.
 */
export function usePick() {
  const sheet = useRef<HTMLDivElement>(null);
  const picks = useRef(0);
  const begin = () => {
    picks.current += 1;
    const mine = picks.current;
    return () => mine === picks.current && sheet.current !== null;
  };
  return { sheet, begin };
}
