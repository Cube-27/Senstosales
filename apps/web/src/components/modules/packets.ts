/** Why a sheet is not saved while a packets cell holds something other than a whole number, and the cell to go to. */
export const packetsError = (itemNo: number | undefined, index: number) =>
  ({ error: `Item ${itemNo}: type packets as a whole number, or leave it empty.`, field: `packets.${index}` }) as const;
