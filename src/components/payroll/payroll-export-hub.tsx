"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, Link2, Send, Unplug } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { PROVIDER_LABEL, type CategoryCodes, type ExportProvider } from "@/lib/payroll/export/formats";
import { PAY_CATEGORIES, PAY_CATEGORY_LABEL } from "@/lib/payroll/export/hours";
import { withSuggestions } from "@/lib/payroll/export/xero-match";
import {
  continueXeroPush,
  disconnectXero,
  exportPayrollFile,
  loadXeroOverview,
  savePayrollExportSettings,
  setEmployeePayrollId,
  startXeroPush,
  type XeroOverview,
  type XeroPushProgress,
} from "@/server/actions/payroll-export";
import type { ProviderSettings, XeroSettings } from "@/server/payroll-export/store";

export interface HubPerson {
  employeeId: string;
  fullName: string;
  email: string;
  hours: string;
  payrollIds: Partial<Record<ExportProvider, string>>;
}

interface HistoryRow {
  id: string;
  provider: ExportProvider;
  period: string;
  periodStart: string;
  status: string;
  people: number;
  hours: string;
  by: string;
  at: string;
}

const ID_LABEL: Record<ExportProvider, string> = { xero: "Xero employee ID", employment_hero: "Employment Hero external ID", myob: "MYOB card ID", generic: "Payroll ID" };

function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PayrollExportHub(props: {
  period: { start: string; end: string; days: number };
  people: HubPerson[];
  notApproved: number;
  initialProvider?: ExportProvider;
  canManage: boolean;
  canExport: boolean;
  settings: { employment_hero: ProviderSettings; myob: ProviderSettings; xero: XeroSettings };
  holidays: string[];
  xero: { configured: boolean; connectedName?: string; connectedAt?: string };
  xeroMessage?: string;
  history: HistoryRow[];
}) {
  const [provider, setProvider] = useState<ExportProvider>(props.initialProvider ?? "xero");
  const totalHours = props.people.reduce((a, p) => a + Number(p.hours), 0);
  const already = props.history.find((h) => h.provider === provider && h.periodStart === props.period.start && h.status !== "failed");

  useEffect(() => {
    if (props.xeroMessage) (props.xeroMessage.startsWith("Xero is connected") ? toast.success : toast.error)(props.xeroMessage);
  }, [props.xeroMessage]);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="People with approved hours" value={String(props.people.length)} />
        <Stat label="Approved paid hours" value={totalHours.toFixed(2)} />
        <Stat label="Still waiting for approval" value={String(props.notApproved)} tone={props.notApproved ? "warning" : undefined} />
      </div>
      {props.notApproved ? (
        <p className="flex items-center gap-2 rounded-lg bg-warning-bg/60 px-3 py-2 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-warning-fg" aria-hidden />
          {props.notApproved} timesheet{props.notApproved === 1 ? " is" : "s are"} not approved yet and won&apos;t be exported.
          <Link className="font-medium text-primary hover:underline" href={`/employer/time/review?from=${props.period.start}&days=${props.period.days}`}>
            Review now
          </Link>
        </p>
      ) : null}

      <nav className="flex flex-wrap gap-1" aria-label="Payroll system">
        {(Object.keys(PROVIDER_LABEL) as ExportProvider[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setProvider(p)}
            aria-current={provider === p ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${provider === p ? "bg-surface text-foreground shadow-xs ring-1 ring-border" : "text-muted-foreground hover:text-foreground"}`}
          >
            {PROVIDER_LABEL[p]}
          </button>
        ))}
      </nav>

      {already ? (
        <p className="rounded-lg border border-border bg-surface-subtle px-3 py-2 text-[13px]">
          This period was already exported to {PROVIDER_LABEL[provider]} on {new Date(already.at).toLocaleString("en-AU")}
          {already.by ? ` by ${already.by}` : ""}. Exporting again {provider === "xero" ? "replaces draft timesheets in Xero" : "creates a second file: import only one of them"}.
        </p>
      ) : null}

      <section className="rounded-xl border border-border bg-surface p-5">{provider === "xero" ? <XeroPanel {...props} /> : <FilePanel key={provider} provider={provider} {...props} />}</section>

      {props.canManage ? <HolidaysCard holidays={props.holidays} /> : null}

      {props.history.length ? (
        <section className="space-y-2">
          <h2 className="text-[15px] font-semibold">Past exports</h2>
          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full text-sm">
              <thead className="bg-surface-subtle text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">When</th>
                  <th className="px-3 py-2 font-medium">System</th>
                  <th className="px-3 py-2 font-medium">Period</th>
                  <th className="px-3 py-2 text-right font-medium">People</th>
                  <th className="px-3 py-2 text-right font-medium">Hours</th>
                  <th className="px-3 py-2 font-medium">Result</th>
                  <th className="px-3 py-2 font-medium">By</th>
                </tr>
              </thead>
              <tbody>
                {props.history.map((h) => (
                  <tr key={h.id} className="border-t border-border">
                    <td className="px-3 py-1.5 whitespace-nowrap">{new Date(h.at).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className="px-3 py-1.5">{PROVIDER_LABEL[h.provider]}</td>
                    <td className="px-3 py-1.5 whitespace-nowrap">{h.period}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{h.people}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{h.hours}</td>
                    <td className="px-3 py-1.5">
                      <Badge tone={h.status === "completed" ? "positive" : h.status === "failed" ? "danger" : h.status === "pushing" ? "primary" : "warning"}>
                        {h.status === "completed" ? "Done" : h.status === "partial" ? "Some left out" : h.status === "pushing" ? "Sending" : h.status === "failed" ? "Failed" : h.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-1.5">{h.by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "warning" ? "text-warning-fg" : ""}`}>{value}</p>
    </div>
  );
}

/** People with hours but no ID in the chosen payroll system, with a box to add it. */
function MissingIds({ provider, people, canManage }: { provider: ExportProvider; people: HubPerson[]; canManage: boolean }) {
  const missing = people.filter((p) => !p.payrollIds[provider]);
  if (!missing.length) {
    return props0(people.length);
  }
  return (
    <div className="space-y-2 rounded-lg border border-warning-fg/30 bg-warning-bg/40 p-3">
      <p className="text-sm font-medium">
        {missing.length} {missing.length === 1 ? "person has" : "people have"} hours but no {ID_LABEL[provider]}, so they&apos;ll be left out of the file.
      </p>
      <p className="text-[13px] text-muted-foreground">Add the ID here, or include it in a staff import.</p>
      <ul className="max-h-72 space-y-1.5 overflow-y-auto">
        {missing.map((p) => (
          <IdRow key={p.employeeId} person={p} provider={provider} canManage={canManage} />
        ))}
      </ul>
    </div>
  );
}

function props0(count: number) {
  return count ? (
    <p className="flex items-center gap-2 text-sm text-positive-fg">
      <CheckCircle2 className="size-4" aria-hidden /> Everyone with hours has an ID for this system.
    </p>
  ) : null;
}

function IdRow({ person, provider, canManage, options }: { person: HubPerson; provider: ExportProvider; canManage: boolean; options?: { value: string; label: string }[] }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const res = await setEmployeePayrollId({ employeeId: person.employeeId, provider, externalId: value });
      if (res.ok) {
        toast.success(`Saved for ${person.fullName}`);
        router.refresh();
      } else toast.error(res.error);
    });
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-[12rem] flex-1">
        <span className="font-medium">{person.fullName}</span>{" "}
        <span className="text-muted-foreground">
          · {person.email} · {person.hours} h
        </span>
      </span>
      {canManage ? (
        <>
          {options ? (
            <Select aria-label={`${ID_LABEL[provider]} for ${person.fullName}`} value={value} onChange={(e) => setValue(e.target.value)} wrapperClassName="w-60">
              <option value="">Choose the Xero employee…</option>
              {options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          ) : (
            <Input aria-label={`${ID_LABEL[provider]} for ${person.fullName}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder={ID_LABEL[provider]} className="h-8 w-52" />
          )}
          <Button type="button" size="sm" variant="secondary" disabled={pending || !value.trim()} onClick={save}>
            Save
          </Button>
        </>
      ) : null}
    </li>
  );
}

function CodesEditor({ codes, onChange, placeholder, help }: { codes: CategoryCodes; onChange: (c: CategoryCodes) => void; placeholder: Record<string, string>; help: string }) {
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-muted-foreground">{help}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {PAY_CATEGORIES.map((c) => (
          <Field key={c} label={PAY_CATEGORY_LABEL[c]} htmlFor={`code-${c}`}>
            <Input id={`code-${c}`} value={codes[c] ?? ""} placeholder={placeholder[c]} onChange={(e) => onChange({ ...codes, [c]: e.target.value })} />
          </Field>
        ))}
      </div>
    </div>
  );
}

function FilePanel(props: Parameters<typeof PayrollExportHub>[0] & { provider: Exclude<ExportProvider, "xero"> }) {
  const { provider } = props;
  const router = useRouter();
  const [pending, start] = useTransition();
  const initial = provider === "generic" ? {} : props.settings[provider];
  const [ehMode, setEhMode] = useState<"shifts" | "categories">(initial.ehMode ?? "shifts");
  const [codes, setCodes] = useState<CategoryCodes>(initial.categoryCodes ?? {});

  const save = () =>
    start(async () => {
      const res = await savePayrollExportSettings({ provider, ehMode: provider === "employment_hero" ? ehMode : undefined, categoryCodes: codes });
      if (res.ok) {
        toast.success("Saved");
        router.refresh();
      } else toast.error(res.error);
    });

  const exportNow = () =>
    start(async () => {
      const res = await exportPayrollFile({ provider, from: props.period.start, days: props.period.days });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const f = res.data!;
      download(f.fileName, f.content, f.mime);
      toast.success(`Downloaded ${f.fileName}: ${f.employeeCount} people, ${(f.totalMinutes / 60).toFixed(2)} hours`);
      if (f.missing.length) toast.error(`${f.missing.length} left out: no ${ID_LABEL[provider]}`);
      router.refresh();
    });

  return (
    <div className="space-y-5">
      {provider === "employment_hero" ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-semibold">Employment Hero Payroll</h2>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted-foreground">
            <li>In Employment Hero: Payroll Settings → Timesheets → turn on &quot;Require start/end times&quot; (needed to import times).</li>
            <li>Each person needs the same External ID here and in Employment Hero.</li>
            <li>Download the file below, then Timesheets → Import, and match the columns by their names.</li>
          </ol>
          {props.canManage ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">What to send</legend>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="ehmode" checked={ehMode === "shifts"} onChange={() => setEhMode("shifts")} className="mt-1" />
                <span>
                  <strong>Shift start and end times</strong> (recommended). Employment Hero applies your award rules, including weekend and evening rates.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="radio" name="ehmode" checked={ehMode === "categories"} onChange={() => setEhMode("categories")} className="mt-1" />
                <span>
                  <strong>Hours per pay category</strong>, if you don&apos;t use award rules in Employment Hero.
                </span>
              </label>
            </fieldset>
          ) : null}
          {props.canManage && ehMode === "categories" ? (
            <CodesEditor
              codes={codes}
              onChange={setCodes}
              placeholder={{ ordinary: "e.g. ORD", saturday: "e.g. SAT", sunday: "e.g. SUN", public_holiday: "e.g. PH" }}
              help="The External ID of each pay category in Employment Hero. Empty ones use the weekday category."
            />
          ) : null}
        </div>
      ) : provider === "myob" ? (
        <div className="space-y-3">
          <h2 className="text-[15px] font-semibold">MYOB Business / AccountRight</h2>
          <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted-foreground">
            <li>Each person needs their MYOB employee card ID here, and the same name as in MYOB.</li>
            <li>The payroll categories below must exist in MYOB and be linked to each employee.</li>
            <li>Download the file, then in MYOB: Settings → Import and export data → Import → Timesheets.</li>
          </ol>
          {props.canManage ? (
            <CodesEditor
              codes={codes}
              onChange={setCodes}
              placeholder={{ ordinary: "Base Hourly", saturday: "e.g. Saturday Penalty", sunday: "e.g. Sunday Penalty", public_holiday: "e.g. Public Holiday" }}
              help="MYOB payroll category names. Empty ones use the weekday category (Base Hourly if that is empty too)."
            />
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <h2 className="text-[15px] font-semibold">Any other payroll system</h2>
          <p className="text-[13px] text-muted-foreground">
            One row per shift: person, email, payroll ID, date, start, end, unpaid break, paid hours, and the paid hours split by the award into weekday, evening, late night, Saturday, Sunday, public holiday and overtime. Opens in Excel and
            Google Sheets.
          </p>
        </div>
      )}

      {provider !== "generic" ? <MissingIds provider={provider} people={props.people} canManage={props.canManage} /> : null}

      <div className="flex flex-wrap gap-2">
        {props.canExport ? (
          <Button type="button" onClick={exportNow} disabled={pending || !props.people.length}>
            <Download /> Download {provider === "myob" ? "MYOB file" : provider === "employment_hero" ? "Employment Hero file" : "CSV"}
          </Button>
        ) : (
          <p className="text-[13px] text-muted-foreground">Exporting needs the payroll calculation permission.</p>
        )}
        {props.canManage && provider !== "generic" ? (
          <Button type="button" variant="secondary" onClick={save} disabled={pending}>
            Save settings
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function XeroPanel(props: Parameters<typeof PayrollExportHub>[0]) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [overview, setOverview] = useState<XeroOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [calendarId, setCalendarId] = useState(props.settings.xero.payrollCalendarId ?? "");
  const [rates, setRates] = useState<CategoryCodes>(props.settings.xero.earningsRateIds ?? {});
  const [suggested, setSuggested] = useState(0);
  const [approveInXero, setApproveInXero] = useState(!!props.settings.xero.approveInXero);
  const [progress, setProgress] = useState<(XeroPushProgress & { total: number; period: string; unmatched: number }) | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!props.xero.connectedName) return;
    let live = true;
    loadXeroOverview().then((res) => {
      if (!live) return;
      if (res.ok) {
        setOverview(res.data!);
        const { codes, filled } = withSuggestions(props.settings.xero.earningsRateIds ?? {}, res.data!.earningsRates);
        if (filled) {
          setRates(codes);
          setSuggested(filled);
        }
      } else setLoadError(res.error);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per connection; saved rates are the starting point
  }, [props.xero.connectedName]);

  const xeroOptions = useMemo(
    () => (overview?.employees ?? []).map((e) => ({ value: e.employeeId, label: `${e.firstName} ${e.lastName}${e.email ? ` (${e.email})` : ""}` })).sort((a, b) => a.label.localeCompare(b.label)),
    [overview],
  );

  if (!props.xero.configured) {
    return (
      <div className="space-y-2 text-sm">
        <h2 className="text-[15px] font-semibold">Xero Payroll</h2>
        <p>Xero isn&apos;t set up on this site yet. One-time setup:</p>
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted-foreground">
          <li>At developer.xero.com → My Apps → New app, choose &quot;Web app&quot;.</li>
          <li>
            Redirect URI: <code className="rounded bg-surface-subtle px-1">https://www.matchbase.com.au/api/integrations/xero/callback</code>
          </li>
          <li>Copy the Client ID and a Client Secret into Vercel as XERO_CLIENT_ID and XERO_CLIENT_SECRET, then redeploy.</li>
        </ol>
      </div>
    );
  }

  if (!props.xero.connectedName) {
    return (
      <div className="space-y-3 text-sm">
        <h2 className="text-[15px] font-semibold">Xero Payroll</h2>
        <p className="text-muted-foreground">
          Connect the Xero organisation that runs your payroll. Approved hours are then sent straight into Xero as timesheets for each person&apos;s pay calendar. You run the pay run, payslips, STP
          and super in Xero as usual.
        </p>
        {props.canManage ? (
          <Button asChild>
            <a href="/api/integrations/xero/connect">
              <Link2 /> Connect Xero
            </a>
          </Button>
        ) : (
          <p>Ask someone who manages payroll data to connect Xero.</p>
        )}
      </div>
    );
  }

  const saveSettings = () =>
    start(async () => {
      const res = await savePayrollExportSettings({ provider: "xero", xero: { payrollCalendarId: calendarId, earningsRateIds: rates, approveInXero } });
      if (res.ok) {
        toast.success("Xero settings saved");
        router.refresh();
      } else toast.error(res.error);
    });

  const send = async () => {
    setSending(true);
    try {
      const started = await startXeroPush({ from: props.period.start, days: props.period.days });
      if (!started.ok) {
        toast.error(started.error);
        return;
      }
      const s = started.data!;
      let p: XeroPushProgress | null = null;
      setProgress({
        sent: 0,
        approved: 0,
        failed: 0,
        skipped: 0,
        remaining: s.toSend,
        waitMs: 0,
        done: false,
        errors: [],
        total: s.toSend,
        period: `${s.period.start} – ${s.period.end}`,
        unmatched: s.unmatched.length + s.otherCalendar.length,
      });
      for (;;) {
        const res = await continueXeroPush({ exportId: s.exportId });
        if (!res.ok) {
          toast.error(res.error);
          break;
        }
        p = res.data!;
        setProgress((prev) => (prev ? { ...prev, ...p! } : prev));
        if (p.done) break;
        await new Promise((r) => setTimeout(r, p!.waitMs));
      }
      if (p?.done) toast.success(`Sent to Xero: ${p.sent + p.approved} timesheets${p.failed ? `, ${p.failed} failed` : ""}`);
      router.refresh();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-[15px] font-semibold">Xero Payroll</h2>
        <Badge tone="positive">Connected: {overview?.tenantName ?? props.xero.connectedName}</Badge>
        {props.canManage ? (
          <>
            {overview && overview.tenants.length > 1 ? (
              <Select
                aria-label="Xero organisation"
                defaultValue={overview.tenants.find((t) => t.tenantName === overview.tenantName)?.tenantId}
                wrapperClassName="w-56"
                onChange={(e) =>
                  start(async () => {
                    const res = await savePayrollExportSettings({ provider: "xero", xero: { tenantId: e.target.value, payrollCalendarId: "" } });
                    if (res.ok) {
                      toast.success("Xero organisation changed");
                      window.location.reload();
                    } else toast.error(res.error);
                  })
                }
              >
                {overview.tenants.map((t) => (
                  <option key={t.tenantId} value={t.tenantId}>
                    {t.tenantName}
                  </option>
                ))}
              </Select>
            ) : null}
            <Button asChild variant="ghost" size="sm">
              <a href="/api/integrations/xero/connect">Reconnect</a>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const res = await disconnectXero();
                  if (res.ok) router.refresh();
                  else toast.error(res.error);
                })
              }
            >
              <Unplug /> Disconnect
            </Button>
          </>
        ) : null}
      </div>

      {loadError ? <p className="rounded-lg bg-danger-bg/50 px-3 py-2 text-danger-fg">{loadError}</p> : null}
      {!overview && !loadError ? <p className="text-muted-foreground">Reading pay calendars and employees from Xero…</p> : null}

      {overview ? (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="Pay calendar in Xero" htmlFor="xero-cal">
              <Select id="xero-cal" value={calendarId} onChange={(e) => setCalendarId(e.target.value)} disabled={!props.canManage}>
                <option value="">Choose…</option>
                {overview.calendars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.type.toLowerCase()}, next period starts {c.startDate})
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-start gap-2 self-end pb-2">
              <input type="checkbox" checked={approveInXero} onChange={(e) => setApproveInXero(e.target.checked)} disabled={!props.canManage} className="mt-1" />
              <span>Approve the timesheets in Xero as they are sent (otherwise they arrive as drafts for your payroll person to approve).</span>
            </label>
          </div>
          <div className="space-y-2">
            <p className="text-[13px] text-muted-foreground">
              Xero pays each kind of hour at the earnings rate you pick here, so the award&apos;s penalty rates come through: Matchbase splits every approved shift by the workplace&apos;s award
              (for retail MA000004: weekdays, after 6pm, Saturday, Sunday, public holidays and overtime). Rates left empty use the weekday rate. Casuals use the casual column when set.
            </p>
            {suggested ? (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
                {suggested} rate{suggested === 1 ? " was" : "s were"} matched from the names of your Xero pay items. Check them, then save.
              </p>
            ) : null}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="text-left text-[12px] text-muted-foreground">
                    <th className="py-1 pr-3 font-medium">Hours</th>
                    <th className="py-1 pr-3 font-medium">Full time and part time</th>
                    <th className="py-1 font-medium">Casual</th>
                  </tr>
                </thead>
                <tbody>
                  {PAY_CATEGORIES.map((c) => (
                    <tr key={c} className="border-t border-border">
                      <td className="py-2 pr-3">{PAY_CATEGORY_LABEL[c]}</td>
                      {([c, `casual_${c}`] as const).map((key) => (
                        <td key={key} className="py-2 pr-3">
                          <Select
                            aria-label={`${PAY_CATEGORY_LABEL[c]}${key.startsWith("casual_") ? " (casual)" : ""}`}
                            value={rates[key] ?? ""}
                            onChange={(e) => setRates({ ...rates, [key]: e.target.value || undefined })}
                            disabled={!props.canManage}
                          >
                            <option value="">{key.startsWith("casual_") ? "Same as full and part time" : c === "ordinary" ? "Each person's ordinary rate" : "Same as weekday"}</option>
                            {overview.earningsRates.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </Select>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {props.canManage ? (
            <Button type="button" variant="secondary" onClick={saveSettings} disabled={pending}>
              Save Xero settings
            </Button>
          ) : null}

          <XeroMatches people={props.people} overview={overview} options={xeroOptions} canManage={props.canManage} />
        </>
      ) : null}

      {progress ? (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="font-medium">
            Xero pay period {progress.period}: {progress.sent + progress.approved} of {progress.total} sent
            {progress.failed ? `, ${progress.failed} failed` : ""}
            {progress.skipped ? `, ${progress.skipped} skipped` : ""}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-bg">
            <div className="h-full bg-primary transition-all" style={{ width: `${progress.total ? ((progress.total - progress.remaining) / progress.total) * 100 : 100}%` }} />
          </div>
          {!progress.done ? <p className="text-[13px] text-muted-foreground">Xero allows 60 requests a minute, so a large team takes a few minutes. Keep this page open.</p> : null}
          {progress.errors.length ? (
            <ul className="max-h-40 space-y-0.5 overflow-y-auto text-[13px] text-danger-fg">
              {progress.errors.map((e, i) => (
                <li key={i}>
                  {e.fullName}: {e.error}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {props.canExport ? (
        <Button type="button" onClick={send} disabled={sending || !overview || !props.settings.xero.payrollCalendarId || !props.people.length}>
          <Send /> {sending ? "Sending to Xero…" : "Send approved hours to Xero"}
        </Button>
      ) : null}
      {overview && !props.settings.xero.payrollCalendarId ? <p className="text-[13px] text-muted-foreground">Choose and save the pay calendar first.</p> : null}
    </div>
  );
}

function XeroMatches({ people, overview, options, canManage }: { people: HubPerson[]; overview: XeroOverview; options: { value: string; label: string }[]; canManage: boolean }) {
  const ids = new Set(overview.employees.map((e) => e.employeeId));
  const emails = new Map<string, number>();
  for (const e of overview.employees) if (e.email) emails.set(e.email.toLowerCase(), (emails.get(e.email.toLowerCase()) ?? 0) + 1);
  const problems = people.filter((p) => (p.payrollIds.xero ? !ids.has(p.payrollIds.xero) : emails.get(p.email.toLowerCase()) !== 1));
  if (!people.length) return null;
  if (!problems.length) {
    return (
      <p className="flex items-center gap-2 text-positive-fg">
        <CheckCircle2 className="size-4" aria-hidden /> All {people.length} people with hours are matched to a Xero employee (by saved ID or email).
      </p>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-warning-fg/30 bg-warning-bg/40 p-3">
      <p className="font-medium">
        {problems.length} {problems.length === 1 ? "person isn't" : "people aren't"} matched to a Xero employee and will be left out.
      </p>
      <p className="text-[13px] text-muted-foreground">People are matched by the same email in Xero. Pick the right Xero employee for anyone else.</p>
      <ul className="max-h-72 space-y-1.5 overflow-y-auto">
        {problems.map((p) => (
          <IdRow key={p.employeeId} person={p} provider="xero" canManage={canManage} options={options} />
        ))}
      </ul>
    </div>
  );
}

function HolidaysCard({ holidays }: { holidays: string[] }) {
  const router = useRouter();
  const [text, setText] = useState(holidays.join("\n"));
  const [pending, start] = useTransition();
  return (
    <details className="rounded-xl border border-border bg-surface p-4">
      <summary className="cursor-pointer text-sm font-medium">Public holidays ({holidays.length})</summary>
      <p className="mt-2 text-[13px] text-muted-foreground">
        Hours on these dates are exported as public holiday hours. Pre-filled with Victorian public holidays: check them against the official list and add any local ones. One date per line
        (YYYY-MM-DD).
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="mt-2 w-full max-w-xs rounded-md border border-border bg-surface p-2 font-mono text-[13px]" />
      <div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const dates = text
                .split(/\s+/)
                .map((s) => s.trim())
                .filter(Boolean);
              const bad = dates.find((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d));
              if (bad) {
                toast.error(`"${bad}" isn't a YYYY-MM-DD date.`);
                return;
              }
              const res = await savePayrollExportSettings({ provider: "generic", holidays: dates });
              if (res.ok) {
                toast.success("Public holidays saved");
                router.refresh();
              } else toast.error(res.error);
            })
          }
        >
          Save holidays
        </Button>
      </div>
    </details>
  );
}
