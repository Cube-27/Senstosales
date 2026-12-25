CREATE INDEX `invoice_item_po_item_id_idx` ON `invoice_item` (`po_item_id`);--> statement-breakpoint
CREATE INDEX `invoice_item_dc_item_id_idx` ON `invoice_item` (`dc_item_id`);--> statement-breakpoint
CREATE INDEX `po_lot_po_item_id_idx` ON `po_lot` (`po_item_id`);--> statement-breakpoint
CREATE INDEX `source_document_kind_key_idx` ON `source_document` (`supplier_id`,`kind`,`key`);