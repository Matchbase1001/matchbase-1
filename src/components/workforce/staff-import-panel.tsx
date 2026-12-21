"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileUp, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { STAFF_IMPORT_TEMPLATE } from "@/lib/workforce/staff-import";
import { importStaffList, type StaffImportResult } from "@/server/actions/staff-import";

const PROVIDER_LABEL: Record<string, string> = { xero: "Xero", employment_hero: "Employment Hero", myob: "MYOB", generic: "Payroll ID" };

function download(name: string, content: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export function StaffImportPanel() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<StaffImportResult | null>(null);

  const preview = (text: string) =>
    start(async () => {
      const res = await importStaffList({ csv: text, apply: false });
      if (res.ok) setResult(res.data!);
      else toast.error(res.error);
    });

  const apply = () =>
    start(async () => {
      const res = await importStaffList({ csv, apply: true });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setResult(res.data!);
      toast.success(`Imported: ${res.data!.created} added, ${res.data!.updated} updated`);
      router.refresh();
    });

  const creates = result?.rows.filter((r) => r.action === "create").length ?? 0;
  const updates = (result?.rows.length ?? 0) - creates;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            <FileUp className="size-4" aria-hidden /> Choose CSV file
            <input
              type="file"
              accept=".csv,.txt,.tsv,text/csv,text/plain"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const text = await f.text();
                setCsv(text);
                setFileName(f.name);
                setResult(null);
                preview(text);
                e.target.value = "";
              }}
            />
          </label>
          <Button type="button" variant="ghost" size="sm" onClick={() => download("matchbase-staff-template.csv", STAFF_IMPORT_TEMPLATE)}>
            <Download /> Download template
          </Button>
          {fileName ? <span className="text-sm text-muted-foreground">{fileName}</span> : null}
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">
          Needed: name and email. Optional: role, employment type (casual, part time, full time), start date (DD/MM/YYYY), location, and each person&apos;s ID in Xero, Employment Hero or MYOB.
          Exported staff lists from those systems work as they are. Importing the same email again updates that person.
        </p>
      </div>

      {result ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm">
              <strong>{creates}</strong> new · <strong>{updates}</strong> already here (will be updated)
              {result.problems.length ? (
                <>
                  {" "}
                  · <strong className="text-danger-fg">{result.problems.length} to fix</strong>
                </>
              ) : null}
            </p>
            {result.applied ? (
              <Badge tone="positive">Imported</Badge>
            ) : (
              <Button type="button" onClick={apply} disabled={pending || !result.rows.length || result.problems.length > 0}>
                <UserPlus /> {pending ? "Importing…" : `Import ${result.rows.length} people`}
              </Button>
            )}
          </div>

          {result.problems.length ? (
            <div className="rounded-lg border border-danger-fg/30 bg-danger-bg/40 p-3 text-sm">
              <p className="font-medium">Fix these lines in the file, then choose it again. Nothing is imported until every line is valid.</p>
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-[13px]">
                {result.problems.map((p, i) => (
                  <li key={i}>
                    Line {p.line}: {p.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.ignoredColumns.length ? <p className="text-[13px] text-muted-foreground">Columns not used: {result.ignoredColumns.join(", ")}</p> : null}

          {result.rows.length ? (
            <div className="max-h-[28rem] overflow-auto rounded-xl border border-border bg-surface">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface-subtle text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Line</th>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Email</th>
                    <th className="px-3 py-2 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Location</th>
                    <th className="px-3 py-2 font-medium">Payroll IDs</th>
                    <th className="px-3 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr key={r.line} className="border-t border-border">
                      <td className="px-3 py-1.5 text-muted-foreground tabular-nums">{r.line}</td>
                      <td className="px-3 py-1.5 font-medium">{r.fullName}</td>
                      <td className="px-3 py-1.5">{r.email}</td>
                      <td className="px-3 py-1.5">{r.roleTitle}</td>
                      <td className="px-3 py-1.5 capitalize">{r.employmentType.replace("_", " ")}</td>
                      <td className="px-3 py-1.5">{r.location ?? <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-3 py-1.5 text-[13px]">
                        {Object.entries(r.payrollIds).length ? (
                          Object.entries(r.payrollIds)
                            .map(([k, v]) => `${PROVIDER_LABEL[k] ?? k}: ${v}`)
                            .join(" · ")
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">{r.action === "create" ? <Badge tone="primary">New</Badge> : <Badge tone="neutral">Update</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : pending ? (
        <p className="text-sm text-muted-foreground">Reading the file…</p>
      ) : null}
    </div>
  );
}
