// The BHEL units the company sells to (INV-86): one row each, a dialog for a new or chosen buyer that saves on its own
// button, and delete after a confirmation. A buyer here is its unit name, GSTIN and state (ARCHITECTURE §8.2); the
// legacy billing address and default flag have no column (EC-57).
import { zodResolver } from "@hookform/resolvers/zod";
import type { RouteOutput } from "@senstosales/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import { z } from "zod";

import { serverErrors, showServerErrors } from "../../../lib/form-errors.ts";
import { Plus } from "../../../lib/icons.ts";
import { Button, ConfirmDialog, FormDialog, useToast } from "../../common/index.ts";
import { TextField } from "./ProfileFields.tsx";
import { buyersQuery, useDeleteBuyer, useSaveBuyer } from "./useSettings.ts";

type Buyer = RouteOutput<"buyers.list">[number];

/** Legacy rule: a buyer needs its name and GSTIN. */
const zBuyerForm = z.object({
  unitName: z.string().trim().min(1, "Type the buyer's name."),
  gstin: z.string().trim().min(1, "Type the buyer's GSTIN."),
  state: z.string(),
});

/** The buyer being edited: a stored one, or a new one (`id` null). */
type Editing = {
  readonly id: string | null;
  readonly stateCode: string | null;
  readonly values: z.input<typeof zBuyerForm>;
};

const NEW: Editing = { id: null, stateCode: null, values: { unitName: "", gstin: "", state: "" } };

const editingOf = (buyer: Buyer): Editing => ({
  id: buyer.id,
  stateCode: buyer.stateCode,
  values: { unitName: buyer.unitName, gstin: buyer.gstin ?? "", state: buyer.state ?? "" },
});

export function BuyersSection() {
  const { data: buyers } = useQuery(buyersQuery);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Buyer | null>(null);
  const remove = useDeleteBuyer();
  const { toast } = useToast();

  const confirmDelete = async (): Promise<void> => {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast("Buyer deleted", deleting.unitName, "success");
    } catch (error) {
      toast("The buyer was not deleted", serverErrors(error).message, "error");
    }
    setDeleting(null);
  };

  return (
    <div className="flex flex-col gap-3">
      <Button type="button" className="self-start" onClick={() => setEditing(NEW)}>
        <Plus aria-hidden />
        Add buyer
      </Button>
      {buyers && buyers.length > 0 && (
        <ul aria-label="Buyers" className="divide-y divide-border rounded-md border border-border">
          {buyers.map((buyer) => (
            <BuyerRow
              key={buyer.id}
              buyer={buyer}
              onEdit={() => setEditing(editingOf(buyer))}
              onDelete={() => setDeleting(buyer)}
            />
          ))}
        </ul>
      )}
      {buyers?.length === 0 && (
        <p className="role-empty-text">No buyers yet. Add the BHEL unit that sends you orders.</p>
      )}

      {editing && <BuyerEditor key={editing.id ?? "new"} editing={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title={`Delete ${deleting?.unitName ?? "this buyer"}?`}
        warningText="This buyer goes away from the list. To get it back, add it again."
        confirmLabel="Delete buyer"
        variant="danger"
        loading={remove.isPending}
      />
    </div>
  );
}

function BuyerRow({
  buyer,
  onEdit,
  onDelete,
}: {
  readonly buyer: Buyer;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}) {
  return (
    <li className="grid min-h-12 items-center gap-x-4 gap-y-1 px-3 py-1 md:grid-cols-[minmax(0,1fr)_11rem_10rem_auto]">
      <span className="truncate role-table-cell" title={buyer.unitName}>
        {buyer.unitName}
      </span>
      <span className="role-table-cell">{buyer.gstin}</span>
      <span className="truncate role-table-cell" title={buyer.state ?? undefined}>
        {buyer.state ?? ""}
      </span>
      <span className="flex items-center gap-1">
        <Button type="button" variant="outline" size="sm" onClick={onEdit}>
          Change
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDelete}>
          Delete
        </Button>
      </span>
    </li>
  );
}

function BuyerEditor({ editing, onClose }: { readonly editing: Editing; readonly onClose: () => void }) {
  const save = useSaveBuyer();
  const { toast } = useToast();
  const form = useForm({ resolver: zodResolver(zBuyerForm), defaultValues: editing.values });

  const submit = form.handleSubmit(async ({ unitName, gstin, state }) => {
    const body = { unitName, gstin, state: state.trim() === "" ? null : state, stateCode: editing.stateCode };
    try {
      await save.mutateAsync({ id: editing.id, body });
    } catch (error) {
      showServerErrors(form.setError, error, { unitName: "unitName", gstin: "gstin", state: "state" });
      return;
    }
    toast("Buyer saved", unitName, "success");
    onClose();
  });

  return (
    <FormProvider {...form}>
      <FormDialog
        open
        onClose={onClose}
        title={editing.id === null ? "Add buyer" : "Change buyer"}
        error={form.formState.errors.root?.message ?? null}
        saving={form.formState.isSubmitting}
        onSave={() => void submit()}
        saveLabel="Save buyer"
      >
        <TextField name="unitName" label="Buyer name" placeholder="Example Unit" />
        <TextField name="gstin" label="Buyer GSTIN" help="15 letters and numbers" />
        <TextField name="state" label="Place of supply" help="The buyer's state" />
      </FormDialog>
    </FormProvider>
  );
}
