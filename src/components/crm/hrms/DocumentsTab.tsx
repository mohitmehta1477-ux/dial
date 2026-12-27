import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { DOC_TYPES, docTypeLabel } from "@/lib/crm/extras";
import { card, field, useEmployees, nameOf } from "./shared";
import { errorMessage } from "@/lib/checked";

import { isHostingerBackend } from "@/lib/crm/backend";
import { DocumentExpiry } from "./TeamTools";
const openDoc = async (path: string) => {
  try {
    const url = await db.employeeDocumentUrl(path);
    window.open(url, "_blank", "noopener");
  } catch (e) {
    toast.error(errorMessage(e));
  }
};

/**
 * Employee document locker.
 * HR uploads and sees everyone's files; an employee sees only their own.
 */
export function DocumentsTab({ manage, meId }: { manage: boolean; meId: string }) {
  const qc = useQueryClient();
  const employees = useEmployees();
  const [userId, setUserId] = useState("");
  const filePicker = useRef<HTMLInputElement>(null);
  const target = manage ? userId || undefined : meId;
  const docs = useQuery({
    enabled: !!meId,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    queryKey: ["employee-documents", target ?? "all"],
    queryFn: () => db.listEmployeeDocuments(target),
  });

  const [limit, show] = useState(25);
  const [expires, setExpires] = useState("");
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<string>(DOC_TYPES[0].value);
  const [file, setFile] = useState<File | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["employee-documents"] });

  const upload = useMutation({
    mutationFn: () => {
      if (!manage || !userId) throw new Error("Select an employee.");
      if (!file) throw new Error("Choose a file to upload.");
      return db.uploadEmployeeDocument({
        user_id: userId,
        ...(expires ? { expires } : {}),
        title: title.trim(),
        doc_type: docType,
        file,
      });
    },
    onSuccess: () => {
      toast.success("Document uploaded for " + nameOf(employees.data, userId));
      if (filePicker.current) filePicker.current.value = "";
      show(25);
      setTitle("");
      setExpires("");
      setFile(null);
      return invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (d: { id: string; storage_path: string }) =>
      db.deleteEmployeeDocument(d.id, d.storage_path),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      {manage ? (
        <section className={card}>
          <h2 className="text-section">Upload a document</h2>
          {employees.isError && <p role="alert">{employees.error.message}</p>}
          <fieldset
            disabled={upload.isPending}
            className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <Label className="text-xs">Employee</Label>
              <select
                className={field}
                aria-label="Employee"
                value={userId}
                onChange={(e) => {
                  setUserId(e.target.value);
                  show(25);
                  upload.reset();
                  setTitle("");
                  setExpires("");
                  setFile(null);
                  if (filePicker.current) filePicker.current.value = "";
                }}
              >
                <option value="">Select employee</option>
                {(employees.data ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name || e.email}
                    {e.employee_code ? " · " + e.employee_code : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Type</Label>
              <select
                className={field}
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
              >
                {DOC_TYPES.map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Title</Label>
              <Input
                aria-label="Document title"
                maxLength={300}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">File</Label>
              <Input
                aria-label="Document file"
                ref={filePicker}
                type="file"
                accept={isHostingerBackend ? ".pdf,.jpg,.jpeg,.png,.webp" : undefined}
                onChange={(e) => {
                  const next = e.target.files?.[0] ?? null;
                  upload.reset();
                  if (!title.trim() || title === file?.name)
                    setTitle(next?.name.slice(0, 300) ?? "");
                  setFile(next);
                }}
              />
              {isHostingerBackend && (
                <p className="mt-1 text-xs text-muted-foreground">
                  PDF, JPG, PNG or WebP · up to 10 MB
                </p>
              )}
            </div>
            {isHostingerBackend && (
              <label className="text-xs">
                Expiry date (optional)
                <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
              </label>
            )}
          </fieldset>
          {upload.isError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {upload.error.message}
            </p>
          )}
          {upload.isSuccess && <p role="status">Uploaded for {nameOf(employees.data, userId)}</p>}
          <Button
            className="mt-4"
            disabled={!userId || !title.trim() || !file || upload.isPending}
            onClick={() => upload.mutate()}
          >
            {upload.isPending ? "Uploading…" : "Upload"}
          </Button>
        </section>
      ) : null}

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section">
            {manage
              ? userId
                ? "Documents · " + nameOf(employees.data, userId)
                : "All documents"
              : "My documents"}
          </h2>
          <Button
            size="sm"
            variant="outline"
            disabled={docs.isFetching}
            onClick={() => void docs.refetch()}
          >
            Refresh documents
          </Button>
        </div>
        {docs.isPending && <p>Loading documents…</p>}
        {docs.isError && <p role="alert">{docs.error.message}</p>}
        <div className="mt-4 space-y-2">
          {(docs.data ?? []).slice(0, limit).map((d) => (
            <div
              key={d.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm transition-colors"
            >
              <span className="font-medium">{d.title}</span>
              {manage ? <span>{nameOf(employees.data, d.user_id)}</span> : null}
              <span className="text-muted-foreground">{docTypeLabel(d.doc_type)}</span>
              <span className="text-muted-foreground text-xs">{d.file_name}</span>
              {isHostingerBackend && (
                <DocumentExpiry
                  key={d.id + (d.expires ?? "")}
                  id={d.id}
                  expires={d.expires ?? ""}
                  manage={manage}
                />
              )}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void openDoc(d.storage_path)}>
                  Open
                </Button>
                {manage ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => remove.mutate({ id: d.id, storage_path: d.storage_path })}
                  >
                    Delete
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
          {(docs.data?.length ?? 0) > limit && (
            <Button variant="outline" onClick={() => show(limit + 25)}>
              Show next documents
            </Button>
          )}
          {docs.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No documents yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
