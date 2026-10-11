"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Papa from "papaparse";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert, CircleCheck, FileSpreadsheet, Upload } from "lucide-react";
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, suggestMapping, validateRows, type ColumnMapping } from "@/lib/import/csv";
import { importApplicants } from "@/server/actions/imports";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { Badge } from "@/components/ui/badge";

const SAMPLE = `Full name,Email,Phone,Location,Years of experience,Skills,Availability,Salary expectation,Source
Jordan Blake,jordan.blake@example.com,0400 111 222,Surry Hills,2,Customer service; Cash handling,Mon Wed Sat,30,SEEK
Riley Chen,riley.chen@example.com,,Glebe,0,Stock control,Sat Sun,28,Indeed
Ava Martin,not-an-email,,Newtown,3,Visual merchandising,Fri Sat,32,Referral`;

export function CsvImport({ jobId, canImport }: { jobId: string; canImport: boolean }) {
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: Record<string, string>[] } | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [result, setResult] = useState<{ imported: number; duplicates: number; errors: number } | null>(null);
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const preview = useMemo(() => (file ? validateRows(file.rows, mapping, new Set()) : []), [file, mapping]);
  const okCount = preview.filter((r) => r.ok).length;

  const load = (name: string, text: string) => {
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    if (parsed.errors.length && !parsed.data.length) {
      toast.error(`Couldn't read that file: ${parsed.errors[0].message}`);
      return;
    }
    const headers = parsed.meta.fields ?? [];
    if (parsed.data.length > MAX_IMPORT_ROWS) {
      toast.error(`That file has ${parsed.data.length.toLocaleString("en")} rows. Import at most ${MAX_IMPORT_ROWS.toLocaleString("en")} at a time.`);
      return;
    }
    setFile({ name, headers, rows: parsed.data });
    setMapping(suggestMapping(headers));
    setResult(null);
  };

  if (!canImport) {
    return <p className="text-sm text-muted-foreground">CSV import isn’t available for your role or plan.</p>;
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Import applicants from CSV</CardTitle>
          <CardDescription>
            Bring in applicants from job boards or spreadsheets. Rows are validated, duplicates are detected, and every import is logged. Imported applicants stay private to your organisation.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            aria-label="Choose CSV file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 10 * 1024 * 1024) {
                toast.error("Files must be 10 MB or smaller.");
                return;
              }
              load(f.name, await f.text());
              e.target.value = "";
            }}
          />
          <Button variant="secondary" onClick={() => inputRef.current?.click()}>
            <Upload /> Choose CSV file
          </Button>
          <Button variant="ghost" onClick={() => load("sample-applicants.csv", SAMPLE)}>
            <FileSpreadsheet /> Use a sample file
          </Button>
          {file ? (
            <span className="text-sm text-muted-foreground">
              {file.name} · {file.rows.length.toLocaleString("en")} rows
            </span>
          ) : null}
        </CardContent>
      </Card>

      {file ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Map columns</CardTitle>
              <CardDescription>We matched columns by name. Check the mapping before importing.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((f) => (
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
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Preview</CardTitle>
                <CardDescription>
                  {okCount} of {preview.length} rows ready. Duplicates against existing applicants are checked on import.
                </CardDescription>
              </div>
              <Button
                disabled={pending || okCount === 0}
                onClick={() =>
                  start(async () => {
                    const res = await importApplicants(jobId, file.rows, mapping, file.name);
                    if (!res.ok) {
                      toast.error(res.error);
                      return;
                    }
                    setResult(res.data!);
                    toast.success(`Imported ${res.data!.imported} applicants. Matching has run on them.`);
                    router.refresh();
                  })
                }
              >
                {pending ? "Importing…" : `Import ${okCount} applicants`}
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              {result ? (
                <p className="mx-5 mb-3 rounded-md bg-positive-bg px-3 py-2 text-sm text-positive-fg">
                  Imported {result.imported}. Skipped {result.duplicates} duplicates and {result.errors} invalid rows.
                </p>
              ) : null}
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-surface-subtle">
                    <tr className="text-left text-xs text-muted-foreground">
                      <th scope="col" className="px-5 py-2 font-medium">
                        Row
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Name
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Email
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 200).map((r) => (
                      <tr key={r.row} className="border-t border-border">
                        <td className="px-5 py-2 text-muted-foreground tabular-nums">{r.row}</td>
                        <td className="px-3 py-2">{r.data?.fullName ?? "—"}</td>
                        <td className="px-3 py-2">{r.data?.email ?? "—"}</td>
                        <td className="px-3 py-2">
                          {r.ok ? (
                            <Badge tone="positive">
                              <CircleCheck aria-hidden /> Ready
                            </Badge>
                          ) : (
                            <span className="flex items-start gap-1.5 text-[13px] text-danger-fg">
                              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {r.errors.join("; ")}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
