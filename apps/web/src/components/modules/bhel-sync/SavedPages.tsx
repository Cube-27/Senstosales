// The other way in, for people who saved the BHEL pages themselves: the same uploads as the lists offer (SPEC-16).
import { useState } from "react";

import { useInvalidate } from "../../../lib/api.ts";
import { FolderOpen, Upload } from "../../../lib/icons.ts";
import { pickHtmlPages, uploadHtml } from "../../../lib/upload.ts";
import { Button, FileUploadModal, FolderImport, startUpload, type UploadRun } from "../../common/index.ts";

const UPLOADS = [
  { route: "po.upload", label: "Upload orders", title: "Add orders" },
  { route: "srv.upload", label: "Upload store receipts", title: "Add store receipts" },
] as const;

interface Shown {
  readonly run: UploadRun;
  readonly title: string;
}

export function SavedPages() {
  const invalidate = useInvalidate();
  const [upload, setUpload] = useState<Shown | null>(null);
  const [folders, setFolders] = useState(false);

  async function pick({ route, title }: (typeof UPLOADS)[number]): Promise<void> {
    const picked = await pickHtmlPages();
    if (picked?.length) setUpload({ title, run: startUpload(picked, (file) => uploadHtml(route, file)) });
  }

  return (
    <section
      aria-labelledby="saved-pages"
      className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-border bg-surface p-4"
    >
      <div>
        <h2 id="saved-pages" className="role-section-title">
          Already saved the BHEL pages?
        </h2>
        <p className="role-helper-text">Add the saved files here. You do not need to log in to BHEL.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {UPLOADS.map((kind) => (
          <Button key={kind.route} variant="outline" onClick={() => void pick(kind)}>
            <Upload aria-hidden />
            {kind.label}
          </Button>
        ))}
        <Button variant="outline" onClick={() => setFolders(true)}>
          <FolderOpen aria-hidden />
          Add a whole folder
        </Button>
      </div>
      <FileUploadModal
        run={upload?.run ?? null}
        title={upload?.title ?? "Add files"}
        onClose={() => {
          setUpload(null);
          void invalidate("po", "srv");
        }}
      />
      <FolderImport open={folders} onClose={() => setFolders(false)} onImported={() => void invalidate("po", "srv")} />
    </section>
  );
}
