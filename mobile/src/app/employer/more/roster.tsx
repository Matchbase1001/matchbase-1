import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useTeamsWorkspace } from "@/lib/area";
import { AlertTriangle, CalendarCog, Send, Sparkles, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { clock, dateLabel, hoursLabel, mondayOf, useStaffingPlan, type AutoRosterPreview } from "@/api/roster";
import { TEAMS_KEY, useTeamsSchedule, type TeamsShift } from "@/api/teams";
import { RosterCalendar } from "@/components/teams/roster-calendar";
import { Alert } from "react-native";
import { Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

function weekOptions() {
  const base = new Date();
  return [0, 1, 2, 3].map((i) => {
    const monday = mondayOf(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i * 7));
    return { monday, label: i === 0 ? "This week" : i === 1 ? "Next week" : `From ${dateLabel(monday)}` };
  });
}

export default function AutoRosterScreen() {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const weeks = useMemo(() => weekOptions(), []);
  const [week, setWeek] = useState(weeks[1]!.monday);
  const remembered = useTeamsWorkspace();
  const pathname = usePathname();
  const staffingPath = pathname.startsWith("/teams") ? "/teams/schedule/staffing" : "/employer/more/staffing";
  const [picked, setWorkplaceId] = useState<string | undefined>(undefined);
  const workplaceId = picked ?? remembered;
  const planQuery = useStaffingPlan(workplaceId);
  const wp = workplaceId ?? planQuery.data?.workplaceId;
  const previewKey = ["employer", "auto-roster", week, wp ?? ""];
  const preview = useQuery({
    queryKey: previewKey,
    enabled: Boolean(planQuery.data),
    queryFn: () => api.get<AutoRosterPreview>(`/employer/auto-roster?week=${week}${wp ? `&workplaceId=${encodeURIComponent(wp)}` : ""}`),
  });
  const roster = useTeamsSchedule(wp, week);
  const apply = useMutation({
    mutationFn: () => api.post<{ created: number; filled?: number; uncovered: number; short: number }>("/employer/auto-roster", { week, workplaceId: wp }),
    onSuccess: (r) => {
      const filled = r.filled ?? 0;
      toast.success(
        [filled ? `Put ${filled} ${filled === 1 ? "person" : "people"} on your open shifts` : null, r.created ? `added ${r.created} draft shifts` : null].filter(Boolean).join(" and ") + ". Check them, then publish.",
      );
      void qc.invalidateQueries({ queryKey: previewKey });
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const publish = useMutation({
    mutationFn: () => api.post<{ published: number; notified: number }>("/employer/roster/publish-week", { week, workplaceId: wp }),
    onSuccess: (r) => {
      toast.success(`Published ${r.published} shifts · ${r.notified} people notified`);
      void qc.invalidateQueries({ queryKey: previewKey });
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (planQuery.isPending) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  if (planQuery.isError) {
    return (
      <Screen>
        <ErrorState error={planQuery.error} onRetry={() => planQuery.refetch()} />
      </Screen>
    );
  }
  const plan = planQuery.data;
  const p = preview.data;
  const short = p?.people.filter((x) => x.shortMinutes > 0) ?? [];
  const coverPct = p && p.totals.neededPersonMinutes ? Math.round((p.totals.coveredPersonMinutes / p.totals.neededPersonMinutes) * 100) : 100;
  const fills = p?.fills ?? [];
  const gaps = p?.gaps ?? [];
  const when = (iso: string, tz: string) =>
    `${new Date(iso).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: tz })} · ${new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz })}`;
  const applyLabel = [fills.length ? `Put ${fills.length} ${fills.length === 1 ? "person" : "people"} on shifts` : null, p?.planReady && p.shifts.length ? `add ${p.shifts.length} shifts` : null]
    .filter(Boolean)
    .join(" and ");
  const byDay = new Map<string, AutoRosterPreview["shifts"]>();
  for (const s of p?.shifts ?? []) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);

  return (
    <Screen onRefresh={() => Promise.all([planQuery.refetch(), preview.refetch(), roster.refetch()])}>
      <VStack gap={space.lg}>
        {plan.workplaces.length > 1 ? (
          <ChipBar>
            {plan.workplaces.map((w) => (
              <Chip key={w.id} label={w.label} selected={w.id === wp} onPress={() => setWorkplaceId(w.id)} />
            ))}
          </ChipBar>
        ) : null}
        <ChipBar>
          {weeks.map((w) => (
            <Chip key={w.monday} label={w.label} selected={w.monday === week} onPress={() => setWeek(w.monday)} />
          ))}
        </ChipBar>

        {preview.isPending ? <SkeletonList rows={3} /> : null}
        {preview.isError ? <ErrorState error={preview.error} onRetry={() => preview.refetch()} /> : null}

        {p && (fills.length || gaps.length) ? (
          <Section title="Your open shifts">
            {fills.map((f) => (
              <Card key={`${f.shiftId}-${f.employeeId}`}>
                <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                  <VStack gap={2} style={{ flex: 1 }}>
                    <Text variant="headline" numberOfLines={1}>
                      {f.name}
                    </Text>
                    <Text color="muted" variant="footnote">
                      {when(f.startsAt, f.timezone)} · {f.roleTitle}
                    </Text>
                  </VStack>
                  <Text variant="caption" weight="700" color={f.basis === "available" ? "positiveFg" : "warningFg"}>
                    {f.basis === "available" ? "Available" : "Can accept or decline"}
                  </Text>
                </HStack>
              </Card>
            ))}
            {gaps.length ? (
              <Banner tone="warning" icon={AlertTriangle} title="Still open" body={gaps.slice(0, 8).map((g) => `${when(g.startsAt, g.timezone)} · ${g.roleTitle}: ${g.missing} more (${g.why})`).join("\n")} />
            ) : null}
          </Section>
        ) : null}
        {p && !p.planReady && p.canEdit && fills.length ? (
          <Button label={applyLabel} icon={Sparkles} loading={apply.isPending} disabled={apply.isPending} onPress={() => apply.mutate()} />
        ) : null}

        {p && !p.planReady ? (
          <Banner
            icon={CalendarCog}
            title={fills.length || gaps.length ? "Build whole weeks too" : "Set staff needed first"}
            body={
              fills.length || gaps.length
                ? "Add your opening hours and how many people you need, and new shifts are made for you as well."
                : "Add shifts, or your opening hours and how many people you need. Then the week can be filled automatically."
            }
          >
            <Button label="Staff needed" onPress={() => router.push(`${staffingPath}${wp ? `?workplaceId=${encodeURIComponent(wp)}` : ""}`)} />
          </Banner>
        ) : null}

        {p && p.planReady ? (
          <>
            <Card>
              <VStack gap={space.xs}>
                <Text variant="headline">{p.workplaceLabel}</Text>
                <Text color="muted" variant="subhead">
                  {p.shifts.length} new shift{p.shifts.length === 1 ? "" : "s"} · {coverPct}% of staff needed covered · {hoursLabel(p.shifts.reduce((t, s) => t + s.paidMinutes, 0))} paid
                </Text>
                {p.draftCount ? (
                  <Text variant="footnote">
                    {p.draftCount} draft shift{p.draftCount === 1 ? "" : "s"} already on this week, not yet published.
                  </Text>
                ) : null}
              </VStack>
            </Card>

            {p.canEdit && (p.shifts.length || fills.length) ? (
              <Button label={applyLabel} icon={Sparkles} loading={apply.isPending} disabled={apply.isPending} onPress={() => apply.mutate()} />
            ) : null}
            {p.canPublish && p.draftCount ? (
              <Button
                label={`Publish week (${p.draftCount})`}
                variant="secondary"
                icon={Send}
                loading={publish.isPending}
                disabled={publish.isPending}
                onPress={() =>
                  Alert.alert("Publish this week?", `${p.draftCount} draft shifts will be published. Each person rostered gets one notification.`, [
                    { text: "Cancel", style: "cancel" },
                    { text: "Publish", onPress: () => publish.mutate() },
                  ])
                }
              />
            ) : null}
            {p.canEdit ? (
              <Button label="Staff needed" variant="plain" icon={CalendarCog} onPress={() => router.push(`${staffingPath}${wp ? `?workplaceId=${encodeURIComponent(wp)}` : ""}`)} />
            ) : null}

            {p.uncovered.length ? (
              <Banner tone="warning" icon={AlertTriangle} title="Not enough people free" body={p.uncovered.slice(0, 8).map((u) => `${dateLabel(u.date)} ${clock(u.startMinutes)}–${clock(u.endMinutes)}: ${u.missing} more`).join("\n") + (p.uncovered.length > 8 ? `\n…and ${p.uncovered.length - 8} more` : "")} />
            ) : null}
            {short.length ? (
              <Banner
                tone="warning"
                icon={Users}
                title="Below minimum weekly hours"
                body={short.slice(0, 10).map((x) => `${x.name}: ${hoursLabel(x.existingPaidMinutes + x.addedPaidMinutes)} of ${x.minWeeklyHours}h`).join("\n") + (short.length > 10 ? `\n…and ${short.length - 10} more` : "")}
              />
            ) : null}

            {[...byDay.entries()].map(([date, shifts]) => (
              <Section key={date} title={`${dateLabel(date)} · ${shifts.length} shift${shifts.length === 1 ? "" : "s"}`}>
                {shifts.map((s, i) => (
                  <Card key={`${s.employeeId}-${i}`}>
                    <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                      <VStack gap={2} style={{ flex: 1 }}>
                        <Text variant="headline" numberOfLines={1}>
                          {s.name}
                        </Text>
                        <Text color="muted" variant="footnote">
                          {hoursLabel(s.paidMinutes)} paid{s.unpaidMinutes ? ` · ${s.unpaidMinutes} min unpaid break` : ""}
                          {s.forHours ? " · to reach their minimum hours" : ""}
                        </Text>
                      </VStack>
                      <Text variant="subhead">
                        {clock(s.startMinutes)} – {clock(s.endMinutes)}
                      </Text>
                    </HStack>
                  </Card>
                ))}
              </Section>
            ))}
            {!p.shifts.length && !fills.length ? <Text color="muted">Nothing more to add. Check the roster below, then publish.</Text> : null}
            <Text variant="footnote" color="muted">
              Drafts aren&apos;t sent to staff until you publish. Check the roster below first; tap a shift to change it.
            </Text>
          </>
        ) : null}
        <WeekRoster days={roster.data?.days} timezone={roster.data?.timezone} loading={roster.isPending && Boolean(wp)} />
        {p?.canPublish && p.draftCount ? (
          <Button
            label={`Looks good · publish ${p.draftCount} shift${p.draftCount === 1 ? "" : "s"}`}
            icon={Send}
            loading={publish.isPending}
            disabled={publish.isPending}
            onPress={() =>
              Alert.alert("Publish this week?", `${p.draftCount} draft shifts will be published. Each person rostered gets one notification.`, [
                { text: "Cancel", style: "cancel" },
                { text: "Publish", onPress: () => publish.mutate() },
              ])
            }
          />
        ) : null}
      </VStack>
    </Screen>
  );
}

/** The week as it stands on the roster, as a calendar: who works which day, drafts outlined. Tap a cell to change it. */
function WeekRoster({ days, timezone, loading }: { days?: { date: string; shifts: TeamsShift[] }[]; timezone?: string; loading: boolean }) {
  if (loading) return <SkeletonList rows={2} />;
  return (
    <VStack gap={space.sm}>
      <Text variant="title3" weight="800" accessibilityRole="header" style={{ paddingHorizontal: space.xs }}>
        Roster for this week
      </Text>
      <Text variant="footnote" color="muted" style={{ paddingHorizontal: space.xs }}>
        Check who&apos;s on each day before you publish. Tap a shift to change it; swipe sideways for the whole week.
      </Text>
      <RosterCalendar days={days ?? []} timezone={timezone ?? "Australia/Melbourne"} />
    </VStack>
  );
}
