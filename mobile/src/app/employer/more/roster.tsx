import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "expo-router";
import { useTeamsWorkspace } from "@/lib/area";
import { AlertTriangle, CalendarCog, Send, Sparkles, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { clock, dateLabel, hoursLabel, mondayOf, useStaffingPlan, type AutoRosterPreview } from "@/api/roster";
import { TEAMS_KEY, useTeamsSchedule, type TeamsShift } from "@/api/teams";
import { RosterCalendar } from "@/components/teams/roster-calendar";
import { Alert, StyleSheet, View } from "react-native";
import { Avatar, Banner, Button, Card, Chip, ChipBar, ErrorState, Hero, HeroButton, HeroChip, HStack, Screen, SkeletonList, Text, Tile, TileRow, useToast, VStack } from "@/components/ui";
import { space, useTheme } from "@/theme";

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
        [filled ? `Put ${filled} ${filled === 1 ? "person" : "people"} on your open shifts` : null, r.created ? `added ${r.created} draft shifts` : null].filter(Boolean).join(" and ") +
          ". Check them, then publish.",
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

  const draftCount = p?.draftCount ?? 0;
  const openPlaces = (roster.data?.days ?? []).reduce((t, d) => t + d.shifts.reduce((u, x) => u + (x.status === "cancelled" ? 0 : x.open), 0), 0);
  const canBuild = Boolean(p?.canEdit && (p.shifts.length || fills.length));
  const goStaffing = () => router.push(`${staffingPath}${wp ? `?workplaceId=${encodeURIComponent(wp)}` : ""}`);
  const confirmPublish = () =>
    Alert.alert("Publish this week?", `${draftCount} draft shift${draftCount === 1 ? "" : "s"} will be published. Each person rostered gets one notification.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Publish", onPress: () => publish.mutate() },
    ]);

  return (
    <Screen onRefresh={() => Promise.all([planQuery.refetch(), preview.refetch(), roster.refetch()])}>
      <VStack gap={space.lg}>
        <Hero>
          <HeroChip label={`Auto-roster · ${p?.workplaceLabel ?? plan.workplaces.find((w) => w.id === wp)?.label ?? "Workplace"}`} />
          <Text variant="title1" weight="800" style={{ color: "#FFFFFF", marginTop: space.sm }}>
            Week of {dateLabel(week)}
          </Text>
          <Text variant="footnote" color="heroMuted">
            {[
              draftCount ? `${draftCount} draft${draftCount === 1 ? "" : "s"} not sent yet` : "Nothing waiting to publish",
              openPlaces ? `${openPlaces} open` : null,
              short.length ? `${short.length} below minimum hours` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          <HStack gap={space.sm} wrap style={{ marginTop: space.md }}>
            {weeks.map((w) => (
              <HeroButton key={w.monday} label={w.label} solid={w.monday === week} onPress={() => setWeek(w.monday)} />
            ))}
          </HStack>
        </Hero>

        {plan.workplaces.length > 1 ? (
          <ChipBar>
            {plan.workplaces.map((w) => (
              <Chip key={w.id} label={w.label} selected={w.id === wp} onPress={() => setWorkplaceId(w.id)} />
            ))}
          </ChipBar>
        ) : null}

        {preview.isPending ? <SkeletonList rows={2} /> : null}
        {preview.isError ? <ErrorState error={preview.error} onRetry={() => preview.refetch()} /> : null}

        {p ? (
          <Step n={1} title="Build" subtitle={p.planReady ? "Fills your open shifts, then adds shifts from Staff needed." : "Fills the open shifts you've made."}>
            {p.planReady ? (
              <TileRow>
                <Tile label="New shifts" value={String(p.shifts.length)} />
                <Tile label="Staff needed covered" value={`${coverPct}%`} hintTone={coverPct < 100 ? "warning" : "positive"} hint={coverPct < 100 ? "Not enough people free" : "All covered"} />
                <Tile label="People on open shifts" value={String(fills.length)} />
                <Tile label="Paid hours added" value={hoursLabel(p.shifts.reduce((t, x) => t + x.paidMinutes, 0))} />
              </TileRow>
            ) : null}

            {fills.length ? (
              <Card padded={false}>
                {fills.map((f, i) => (
                  <PersonLine
                    key={`${f.shiftId}-${f.employeeId}`}
                    first={i === 0}
                    name={f.name}
                    detail={`${when(f.startsAt, f.timezone)} · ${f.roleTitle}`}
                    tag={f.basis === "available" ? "Available" : "Can accept or decline"}
                    tone={f.basis === "available" ? "positive" : "warning"}
                  />
                ))}
              </Card>
            ) : null}

            {byDay.size ? (
              <Card padded={false}>
                {[...byDay.entries()].flatMap(([date, shifts]) =>
                  shifts.map((x, i) => (
                    <PersonLine
                      key={`${date}-${x.employeeId}-${i}`}
                      first={false}
                      name={x.name}
                      detail={`${dateLabel(date)} · ${clock(x.startMinutes)}–${clock(x.endMinutes)} · ${hoursLabel(x.paidMinutes)} paid`}
                      tag={x.forHours ? "For their minimum hours" : "New shift"}
                      tone={x.forHours ? "intelligence" : "primary"}
                    />
                  )),
                )}
              </Card>
            ) : null}

            {gaps.length || p.uncovered.length ? (
              <Banner
                tone="warning"
                icon={AlertTriangle}
                title="Still open"
                body={[
                  ...gaps.slice(0, 6).map((g) => `${when(g.startsAt, g.timezone)} · ${g.roleTitle}: ${g.missing} more (${g.why})`),
                  ...p.uncovered.slice(0, 6).map((u) => `${dateLabel(u.date)} ${clock(u.startMinutes)}–${clock(u.endMinutes)}: ${u.missing} more`),
                ].join("\n")}
              />
            ) : null}
            {short.length ? (
              <Banner
                tone="warning"
                icon={Users}
                title="Below minimum weekly hours"
                body={short
                  .slice(0, 10)
                  .map((x) => `${x.name}: ${hoursLabel(x.existingPaidMinutes + x.addedPaidMinutes)} of ${x.minWeeklyHours}h`)
                  .join("\n")}
              />
            ) : null}

            {canBuild ? (
              <Button label={applyLabel} icon={Sparkles} loading={apply.isPending} disabled={apply.isPending} onPress={() => apply.mutate()} />
            ) : (
              <Text color="muted" variant="subhead">
                {p.planReady || fills.length || gaps.length ? "Nothing more to add for this week." : "Add shifts, or set your opening hours and how many people you need."}
              </Text>
            )}
            {p.canEdit ? <Button label={p.planReady ? "Opening hours & staff needed" : "Set opening hours & staff needed"} variant="plain" icon={CalendarCog} onPress={goStaffing} /> : null}
          </Step>
        ) : null}

        <Step n={2} title="Check" subtitle="Who works which day. Drafts are outlined. Tap a shift to replace someone or change it.">
          <WeekRoster days={roster.data?.days} timezone={roster.data?.timezone} loading={roster.isPending && Boolean(wp)} />
        </Step>

        {p?.canPublish ? (
          <Step n={3} title="Publish" subtitle="Staff are told about their shifts and can accept them.">
            <Button
              label={draftCount ? `Looks good · publish ${draftCount} shift${draftCount === 1 ? "" : "s"}` : "Nothing to publish"}
              icon={Send}
              loading={publish.isPending}
              disabled={!draftCount || publish.isPending}
              onPress={confirmPublish}
            />
          </Step>
        ) : null}
      </VStack>
    </Screen>
  );
}

/** A numbered step: 1 Build, 2 Check, 3 Publish. */
function Step({ n, title, subtitle, children }: { n: number; title: string; subtitle: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <VStack gap={space.md}>
      <HStack gap={space.md} style={{ alignItems: "flex-start", paddingHorizontal: space.xs }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}>
          <Text variant="subhead" weight="800" style={{ color: colors.primaryForeground }}>
            {n}
          </Text>
        </View>
        <VStack gap={2} style={{ flex: 1 }}>
          <Text variant="title3" weight="800" accessibilityRole="header">
            {title}
          </Text>
          <Text variant="footnote" color="muted">
            {subtitle}
          </Text>
        </VStack>
      </HStack>
      {children}
    </VStack>
  );
}

function PersonLine({ name, detail, tag, tone, first }: { name: string; detail: string; tag: string; tone: "positive" | "warning" | "primary" | "intelligence"; first: boolean }) {
  const { colors } = useTheme();
  const c = {
    positive: [colors.positiveBg, colors.positiveFg],
    warning: [colors.warningBg, colors.warningFg],
    primary: [colors.primarySoft, colors.primary],
    intelligence: [colors.intelligenceSoft, colors.intelligenceText],
  }[tone];
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        borderTopWidth: first ? 0 : StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
      }}
    >
      <Avatar name={name} size={36} />
      <VStack gap={1} style={{ flex: 1 }}>
        <Text variant="subhead" weight="700" numberOfLines={1}>
          {name}
        </Text>
        <Text variant="footnote" color="muted" numberOfLines={1}>
          {detail}
        </Text>
      </VStack>
      <View style={{ backgroundColor: c[0], paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, maxWidth: 120 }}>
        <Text variant="caption" weight="700" style={{ color: c[1] }} numberOfLines={2}>
          {tag}
        </Text>
      </View>
    </View>
  );
}

/** The week as it stands on the roster, as a calendar. */
function WeekRoster({ days, timezone, loading }: { days?: { date: string; shifts: TeamsShift[] }[]; timezone?: string; loading: boolean }) {
  if (loading) return <SkeletonList rows={2} />;
  return <RosterCalendar days={days ?? []} timezone={timezone ?? "Australia/Melbourne"} />;
}
