// What the challan and invoice screens share: the receipts linked in a detail subtitle, and a list's header buttons.
import { Link, useNavigate } from "@tanstack/react-router";

import { FileText, Plus } from "../../lib/icons.ts";
import { Button, ExcelButton } from "../common/index.ts";

/** The subtitle's linked SRVs (INV-37), after a separator; nothing when none is linked. */
export function LinkedSrvs({ srvs }: { readonly srvs: readonly { readonly id: string; readonly number: string }[] }) {
  if (srvs.length === 0) return null;
  return (
    <>
      <span className="opacity-40">•</span>
      <span className="inline-flex gap-1">
        SRV:
        {srvs.map((srv) => (
          <Link key={srv.id} to="/srv/$id" params={{ id: srv.id }} className="role-reference-link">
            {srv.number}
          </Link>
        ))}
      </span>
    </>
  );
}

/** A document list's header actions: the list export and the create form. */
export function ListHeaderActions({
  downloading,
  onDownload,
  createTo,
  createLabel,
}: Readonly<{
  downloading: boolean;
  onDownload(): void;
  createTo: "/dc/create" | "/invoice/create";
  createLabel: string;
}>) {
  const navigate = useNavigate();
  return (
    <>
      <ExcelButton loading={downloading} onClick={onDownload}>
        <FileText aria-hidden />
        Download list
      </ExcelButton>
      <Button size="sm" onClick={() => void navigate({ to: createTo })}>
        <Plus aria-hidden />
        {createLabel}
      </Button>
    </>
  );
}
