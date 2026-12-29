import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, FileOutput, MapPin, Users } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { requireEmployer } from "@/server/auth/session";
import { brand } from "@/config/brand";
import { ClockTabletSettings } from "@/components/workforce/clock-tablet-settings";
import { StaffInfoSettings } from "@/components/workforce/staff-info-settings";
import { loadKioskSettings } from "@/server/clock-kiosk";

export const metadata: Metadata = { title: "Time & pay" };

export default async function TimeAttendancePage() {
  const ctx = await requireEmployer();
  const fenced = (ctx.org.workplaces ?? []).filter((w) => w.latitude !== undefined && w.geofenceRadiusM);
  const kiosk = ctx.can("settings:manage") ? await loadKioskSettings(ctx.org.id) : null;
  const places = kiosk
    ? (ctx.org.workplaces ?? []).map((w) => ({
        id: w.id,
        label: w.label,
        method: kiosk.methods?.[w.id] ?? ("location" as const),
        radiusM: w.latitude !== undefined ? w.geofenceRadiusM : undefined,
        devices: kiosk.devices
          .filter((d) => d.workplaceId === w.id && !d.revokedAt && (d.secretHash || (d.pairExpiresAt ?? "") > new Date().toISOString()))
          .map((d) => ({ id: d.id, label: d.label, paired: !!d.secretHash, lastSeenAt: d.lastSeenAt, pairExpiresAt: d.pairExpiresAt })),
      }))
    : [];
  const steps = [
    {
      show: ctx.can("settings:manage"),
      icon: MapPin,
      title: "1. Set the clock-in area",
      body: fenced.length
        ? `Clock-in is limited to ${fenced.map((w) => `${w.geofenceRadiusM} m around ${w.label}`).join(", ")}.`
        : "Give the venue a location and radius (for example 500 m). Staff can then only clock in and out there.",
      href: "/employer/details#locations",
      cta: fenced.length ? "Change locations" : "Set it up",
      done: fenced.length > 0,
    },
    {
      show: ctx.can("employees:edit"),
      icon: Users,
      title: "2. Import staff",
      body: "Upload one spreadsheet with everyone's name, email and payroll ID. They sign in with that email and can clock in straight away.",
      href: "/employer/time/import",
      cta: "Import staff",
    },
    {
      show: ctx.can("timesheets:approve"),
      icon: ClipboardCheck,
      title: "3. Review timesheets",
      body: "Clocking out creates a timesheet. Approve the clean ones in one go and look only at the exceptions.",
      href: "/employer/time/review",
      cta: "Review timesheets",
    },
    {
      show: ctx.can("payroll:view"),
      icon: FileOutput,
      title: "4. Export to payroll",
      body: "Send approved hours to Xero, or download the import file for Employment Hero, MYOB or any other payroll system.",
      href: "/employer/time/export",
      cta: "Export to payroll",
    },
  ].filter((s) => s.show);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Time & pay"
        title="Time & attendance"
        description="Staff clock in and out on their phone at the venue, by GPS or by scanning the clock-in tablet. You approve the hours and send them to your payroll system, which pays people, issues payslips, reports to the ATO and pays super."
      />
      {steps.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {steps.map((s) => (
            <Link key={s.href} href={s.href} className="group rounded-xl border border-border bg-surface p-5 transition-colors hover:border-primary/50">
              <div className="flex items-center gap-2">
                <s.icon className="size-4 text-primary" aria-hidden />
                <h2 className="text-[15px] font-semibold">{s.title}</h2>
                {"done" in s && s.done ? <span className="ml-auto text-xs font-medium text-positive-fg">Done</span> : null}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{s.body}</p>
              <p className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary">
                {s.cta} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </p>
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Your access doesn&apos;t include time and attendance. Ask an owner to add it.</p>
      )}
      {places.length ? <ClockTabletSettings places={places} siteUrl={brand.siteUrl} /> : null}
      {ctx.can("roster:view") && (ctx.org.workplaces ?? []).length ? (
        <StaffInfoSettings
          canEdit={ctx.can("roster:edit")}
          places={(ctx.org.workplaces ?? []).map((w) => {
            const i = ctx.org.settings.staffInfo?.[w.id] ?? {};
            return { id: w.id, label: w.label, address: i.address ?? w.location ?? "", notes: i.notes ?? "", coworkers: i.coworkers ?? "everyone" };
          })}
        />
      ) : null}
      <p className="text-sm">
        <Link className="text-primary hover:underline" href="/employer/requests?tab=workplace">
          Corrections and requests from staff
        </Link>
      </p>
    </div>
  );
}
