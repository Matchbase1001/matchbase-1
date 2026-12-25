"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Papa from "papaparse";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, Download, Upload } from "lucide-react";
import {
  EMPLOYEE_CSV_TEMPLATE,
  EMPLOYEE_IMPORT_FIELDS,
  MAX_EMPLOYEE_IMPORT_ROWS,
  suggestEmployeeMapping,
  withCombinedName,
  validateEmployeeRows,
  type EmployeeColumnMapping,
} from "@/lib/workforce/employee-csv";
import { commitEmployeeCsvImport, previewEmployeeCsvImport } from "@/server/actions/employee-import";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/primitives";
import { Sheet, SheetContent } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

export function EmployeeCsvImportButton({ canImport, className }: { canImport: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!canImport) return null;
  return (
    <>
      <Button type="button" variant="secondary" size="md" className={cn("h-10 rounded-xl px-4", className)} onClick={() => setOpen(true)} data-testid="employee-csv-import">
        <Upload aria-hidden /> Import
      </Button>
      <EmployeeCsvImportSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

function EmployeeCsvImportSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [mapping, setMapping] = useState<EmployeeColumnMapping>({});
  const [updateExisting, setUpdateExisting] = useState(false);
  const [mode, setMode] = useState<"all_or_nothing" | "per_row">("all_or_nothing");
  const [serverPreview, setServerPreview] = useState<{ createCount: number; updateCount: number; errorCount: number } | null>(null);

  const preview = useMemo(
    () =>
      file
        ? validateEmployeeRows(file.rows, mapping, { byEmail: new Map(), byUserId: new Map(), emailToUserId: new Map() }, { updateExisting })
        : [],
    [file, mapping, updateExisting],
  );
  const okCount = preview.filter((r) => r.ok).length;

  const load = (name: string, text: string) => {
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    if (parsed.errors.length && !parsed.data.length) {
      toast.error(`Couldn't read that file: ${parsed.errors[0]?.message}`);
      return;
    }
    const headers = parsed.meta.fields ?? [];
    if (parsed.data.length > MAX_EMPLOYEE_IMPORT_ROWS) {
      toast.error(`Import at most ${MAX_EMPLOYEE_IMPORT_ROWS.toLocaleString("en")} rows at a time.`);
      return;
    }
    const combined = withCombinedName(headers, parsed.data);
    setFile({ name, headers: combined.headers, rows: combined.rows });
    setMapping(suggestEmployeeMapping(combined.headers));
    setServerPreview(null);
  };

  function downloadTemplate() {
    const blob = new Blob([EMPLOYEE_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "matchbase-employee-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        title="Import employees from CSV"
        description="Map columns, preview duplicates, then confirm. CSV fields never grant admin or elevated access."
        side="right"
        className="sm:max-w-xl"
      >
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            aria-label="Choose employee CSV"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 4 * 1024 * 1024) {
                toast.error("Files must be 4 MB or smaller.");
                return;
              }
              load(f.name, await f.text());
              e.target.value = "";
            }}
          />
          <Button type="button" variant="secondary" size="sm" onClick={() => inputRef.current?.click()}>
            <Upload className="size-3.5" aria-hidden /> Choose CSV
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={downloadTemplate}>
            <Download className="size-3.5" aria-hidden /> Download template
          </Button>
          {file ? (
            <span className="text-sm text-muted-foreground">
              {file.name} · {file.rows.length} rows
            </span>
          ) : null}
        </div>

        {file ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {EMPLOYEE_IMPORT_FIELDS.map((f) => (
                <label key={f.key} className="flex flex-col gap-1.5 text-[13px] font-medium">
                  <span>
                    {f.label}
                    {f.required ? <span className="text-danger-fg"> *</span> : null}
                  </span>
                  <Select value={mapping[f.key] ?? ""} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value || undefined })}>
                    <option value="">— Not imported —</option>
                    {file.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </label>
              ))}
            </div>

            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={updateExisting} onCheckedChange={(c) => setUpdateExisting(c === true)} />
              <span>
                <span className="font-medium">Update existing matches</span>
                <span className="block text-xs text-muted-foreground">When email/user already exists in this org, update that card instead of failing.</span>
              </span>
            </label>

            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
              Commit mode
              <Select value={mode} onChange={(e) => setMode(e.target.value as "all_or_nothing" | "per_row")}>
                <option value="all_or_nothing">All or nothing (recommended)</option>
                <option value="per_row">Per-row results (store errors, commit valid rows)</option>
              </Select>
            </label>

            <div className="max-h-64 overflow-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface-subtle">
                  <tr className="text-left text-xs text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Row</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Email</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.slice(0, 100).map((r) => (
                    <tr key={r.row} className="border-t border-border">
                      <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{r.row}</td>
                      <td className="px-3 py-1.5">{r.data?.fullName ?? "—"}</td>
                      <td className="px-3 py-1.5">{r.data?.email ?? "—"}</td>
                      <td className="px-3 py-1.5">
                        {r.ok ? (
                          <Badge tone="positive">
                            <CircleCheck aria-hidden /> {r.policy === "update" ? "Update" : "Create"}
                          </Badge>
                        ) : (
                          <span className="flex items-start gap-1 text-[12px] text-danger-fg">
                            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {r.errors.join("; ")}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {serverPreview ? (
              <p className="text-sm text-muted-foreground">
                Server check: {serverPreview.createCount} create · {serverPreview.updateCount} update · {serverPreview.errorCount} errors
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const res = await previewEmployeeCsvImport({
                      rows: file.rows,
                      mapping,
                      updateExisting,
                      fileName: file.name,
                    });
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    setServerPreview({
                      createCount: res.data!.createCount,
                      updateCount: res.data!.updateCount,
                      errorCount: res.data!.errorCount,
                    });
                    toast.success("Preview refreshed against your live team.");
                  })
                }
              >
                {pending ? "Checking…" : "Refresh server preview"}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={pending || okCount === 0}
                onClick={() =>
                  start(async () => {
                    const res = await commitEmployeeCsvImport({
                      rows: file.rows,
                      mapping,
                      updateExisting,
                      fileName: file.name,
                      mode,
                    });
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    toast.success(
                      `Imported: ${res.data!.created} created, ${res.data!.updated} updated` +
                        (res.data!.errors ? `, ${res.data!.errors} errors stored` : ""),
                    );
                    onOpenChange(false);
                    setFile(null);
                    router.refresh();
                  })
                }
              >
                {pending ? "Importing…" : `Confirm import (${okCount})`}
              </Button>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
