import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { DisconnectButton, SalesSettingsForm, SampleButton, SyncButton, UseForRosterButton } from "@/components/sales/sales-controls";
import { AUTO_ROSTER_WEEKDAYS } from "@/lib/workforce/auto-roster";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { salesStatus } from "@/server/actions/sales";
import { requireEmployer } from "@/server/auth/session";
import { workplaceSalesWeek } from "@/server/sales/view";

export const metadata: Metadata = { title: "Sales & staffing" };

const SQUARE_MESSAGES: Record<string, string> = {
  connected: "Square is connected and the last eight weeks of sales are in.",
  connected_sync_later: "Square is connected. Reading past sales didn't finish; press Sync now or wait for tonight's update.",
  cancelled: "Connecting Square was cancelled.",
  expired: "That Square sign-in link expired. Try connecting again.",
  failed: "Connecting Square didn't work.",
  not_configured: "Square isn't set up on this site yet. Add SQUARE_APP_ID and SQUARE_APP_SECRET in Vercel, then redeploy.",
};

const DAY: Record<string, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const aud = (cents: number) => `$${Math.round(cents / 100).toLocaleString("en-AU")}`;
const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "am" : "pm"}`;

export default async function SalesPage({ searchParams }: { searchParams: Promise<{ week?: string; workplaceId?: string; square?: string; reason?: string }> }) {
  const ctx = await requireEmployer("payroll:view");
  const sp = await searchParams;
  const status = await salesStatus();
  if (!status.ok) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Teams" title="Sales & staffing" description="Your Square sales by hour, next to your roster." />
        <Card>
          <CardHeader>
            <CardTitle>Sales couldn&apos;t be loaded right now</CardTitle>
            <CardDescription>{status.error} Your roster and timesheets aren&apos;t affected. Try again in a minute.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }
  const s = status.data!;
  const place = (ctx.org.workplaces ?? []).find((w) => w.id === sp.workplaceId) ?? (ctx.org.workplaces ?? []).find((w) => s.locations.some((l) => l.workplaceId === w.id)) ?? ctx.org.workplaces?.[0];
  const tz = place?.timezone || ctx.org.settings.timezone || "Australia/Melbourne";
  const weekMonday = sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : weekMondayParam(new Date().toISOString(), tz);
  const view = s.connected && place ? await workplaceSalesWeek(ctx.org.id, place.id, weekMonday, tz).catch(() => null) : null;
  const today = zonedParts(new Date(), tz).date;
  const href = (week: string, wp = place?.id) => `/employer/sales?week=${week}${wp ? `&workplaceId=${wp}` : ""}`;
  const notice = sp.square ? SQUARE_MESSAGES[sp.square] : null;
  const maxHeat = view ? Math.max(1, ...AUTO_ROSTER_WEEKDAYS.flatMap((d) => view.heat[d])) : 1;
  const hours = view ? [...new Set(AUTO_ROSTER_WEEKDAYS.flatMap((d) => view.heat[d].map((c, h) => (c > 0 ? h : -1)).filter((h) => h >= 0)))].sort((a, b) => a - b) : [];
  const fromHour = hours[0] ?? 9;
  const toHour = hours[hours.length - 1] ?? 18;
  const hourRange = Array.from({ length: toHour - fromHour + 1 }, (_, i) => fromHour + i);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Teams"
        title="Sales & staffing"
        description="Your Square sales by hour, next to your roster: see your busy hours, roster more people when it's busy and fewer when it's quiet, and keep wages in proportion to sales."
        actions={s.connected && !s.sample && s.canManage ? <SyncButton /> : null}
      />
      {notice ? (
        <p className="rounded-lg border border-border bg-surface-subtle px-4 py-3 text-sm">
          {notice}
          {sp.reason ? <span className="text-muted-foreground"> {sp.reason}</span> : null}
        </p>
      ) : null}

      {!s.connected ? (
        <Card>
          <CardHeader>
            <CardTitle>Connect Square</CardTitle>
            <CardDescription>
              You sign in at Square and approve read-only access to your business name, locations and payments. Matchbase can&apos;t take payments, refund or change
              anything in Square. There&apos;s no fee from Square for this. The last eight weeks of sales come in straight away, then it updates every night.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {s.canManage ? (
              <Button asChild>
                <a href="/api/integrations/square/connect">Connect Square</a>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">Ask someone with payroll settings access to connect Square.</p>
            )}
            {s.demo && s.canManage ? <SampleButton /> : null}
          </CardContent>
        </Card>
      ) : null}

      {s.connected ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href={href(addDaysToDate(weekMonday, -7))} aria-label="Previous week">
                <ChevronLeft />
              </Link>
            </Button>
            <span className="text-sm font-medium">Week of {new Date(`${weekMonday}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</span>
            <Button asChild variant="ghost" size="sm">
              <Link href={href(addDaysToDate(weekMonday, 7))} aria-label="Next week">
                <ChevronRight />
              </Link>
            </Button>
            {(ctx.org.workplaces ?? []).length > 1
              ? (ctx.org.workplaces ?? []).map((w) => (
                  <Link key={w.id} href={href(weekMonday, w.id)} className={`rounded-md px-2 py-1 text-[13px] ${w.id === place?.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-surface-subtle"}`}>
                    {w.label}
                  </Link>
                ))
              : null}
            <span className="ml-auto text-[13px] text-muted-foreground">
              {s.merchantName}
              {s.lastSyncedAt ? ` · updated ${new Date(s.lastSyncedAt).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz })}` : ""}
              {s.lastSyncError ? ` · last update failed: ${s.lastSyncError}` : ""}
            </span>
          </div>

          {view ? (
            <>
              <MetricTileGrid>
                <MetricTile label={weekMonday > today ? "Expected sales" : "Sales this week"} value={aud(weekMonday > today ? view.forecastCents : view.actualCents)} sub={weekMonday > today ? "From a typical recent week" : `Heading for about ${aud(view.forecastCents)}`} />
                <MetricTile label="Week before" value={aud(view.lastWeekCents)} sub="Actual sales" />
                <MetricTile label="Typical week" value={aud(view.typicalCents)} sub={`Average of the last ${view.weeksUsed} week${view.weeksUsed === 1 ? "" : "s"} with sales`} />
                <MetricTile
                  label="Busiest hour"
                  value={view.busiest ? `${DAY[view.busiest.weekday]} ${hourLabel(view.busiest.hour)}` : "–"}
                  sub={view.busiest ? `About ${aud(view.busiest.cents)} in that hour` : undefined}
                />
              </MetricTileGrid>

              <Card>
                <CardHeader>
                  <CardTitle>Busy hours and people suggested</CardTitle>
                  <CardDescription>
                    Average sales per hour over recent weeks. The number in each box is how many people to have on, at {aud(view.target.salesPerStaffHourCents)} of
                    sales per person per hour (at least {view.target.minStaff}). Darker means busier.
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="text-[12px]">
                    <thead>
                      <tr>
                        <th className="pr-2" />
                        {hourRange.map((h) => (
                          <th key={h} className="px-1 font-normal text-muted-foreground">
                            {hourLabel(h)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {AUTO_ROSTER_WEEKDAYS.map((d) => (
                        <tr key={d}>
                          <td className="pr-2 font-medium">{DAY[d]}</td>
                          {hourRange.map((h) => {
                            const c = view.heat[d][h] ?? 0;
                            const p = view.people[d][h] ?? 0;
                            return (
                              <td key={h} className="p-0.5">
                                <div
                                  title={`${DAY[d]} ${hourLabel(h)}: about ${aud(c)}${p ? `, ${p} ${p === 1 ? "person" : "people"}` : ""}`}
                                  className="flex h-8 w-11 items-center justify-center rounded text-[12px] font-medium"
                                  style={{ background: c > 0 ? `color-mix(in oklab, var(--primary) ${Math.round(10 + (c / maxHeat) * 75)}%, transparent)` : "var(--surface-subtle)", color: c / maxHeat > 0.55 ? "white" : undefined }}
                                >
                                  {p || ""}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    {place && ctx.can("roster:edit") ? <UseForRosterButton workplaceId={place.id} label={place.label} /> : null}
                    <Link href={`/employer/roster?week=${weekMonday}${place ? `&workplaceId=${place.id}` : ""}`} className="text-sm font-medium text-primary hover:underline">
                      Open the roster
                    </Link>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>This week by day</CardTitle>
                </CardHeader>
                <CardContent>
                  <table className="w-full text-sm">
                    <thead className="text-left text-muted-foreground">
                      <tr>
                        <th className="py-1 font-normal">Day</th>
                        <th className="py-1 font-normal">Actual</th>
                        <th className="py-1 font-normal">Typical</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.days.map((d) => (
                        <tr key={d.date} className="border-t border-border">
                          <td className="py-1.5">
                            {DAY[d.weekday]} {Number(d.date.slice(8))}
                          </td>
                          <td className="py-1.5">{d.actualCents == null ? "–" : aud(d.actualCents)}</td>
                          <td className="py-1.5 text-muted-foreground">{aud(d.typicalCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </>
          ) : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                {place ? `No sales yet for ${place.label}. Check that a Square location is matched to it below${s.sample ? "" : ", then press Sync now"}.` : "Add a workspace first."}
              </CardContent>
            </Card>
          )}

          {s.canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>Settings</CardTitle>
                <CardDescription>Match each Square location to a workspace, and set how much one person can sell in an hour. Retail shops often use $100–$200.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <SalesSettingsForm locations={s.locations} workplaces={s.workplaces} target={s.target} />
                <DisconnectButton />
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
