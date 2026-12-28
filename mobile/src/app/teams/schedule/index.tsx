import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight, Plus, Send, Sparkles } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { dollars, STATUS_LABEL, TEAMS_KEY, timeIn, useTeamsOverview, useTeamsSchedule, useTeamsScheduleWeeks, type TeamsShift } from "@/api/teams";
import { Badge, Card, ErrorState, Hero, HeroButton, HStack, Screen, Section, SegmentedControl, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { RosterCalendar } from "@/components/teams/roster-calendar";
import { DayRoster, MonthRoster } from "@/components/teams/roster-views";
import { useActiveWorkspaceId, useTeamsWorkspace } from "@/lib/area";
import { space, useTheme } from "@/theme";

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default function TeamsSchedule() {
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const ws = useActiveWorkspaceId(overview.data?.workspace?.id);
  const [week, setWeek] = useState(() => mondayOf(new Date()));
  const [view, setView] = useState<"day" | "week" | "month" | "list">("week");
  const [day, setDay] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [month, setMonth] = useState(() => new Date().toLocaleDateString("en-CA").slice(0, 7));
  const query = useTeamsSchedule(ws, week);
  // The month view loads every week that touches the month.
  const monthWeeks = useMemo(() => {
    const first = new Date(`${month}-01T12:00:00`);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0, 12);
    const out: string[] = [];
    for (let m = mondayOf(first); m <= last.toLocaleDateString("en-CA"); m = addDays(m, 7)) out.push(m);
    return out;
  }, [month]);
  const monthQueries = useTeamsScheduleWeeks(view === "month" ? ws : undefined, monthWeeks);
  const monthDays = monthQueries.flatMap((q) => q.data?.days ?? []);
  const shiftMonth = (n: number) => {
    const d = new Date(`${month}-01T12:00:00`);
    d.setMonth(d.getMonth() + n);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const goDay = (date: string) => {
    setDay(date);
    setWeek(mondayOf(new Date(`${date}T12:00:00`)));
  };
  const step = (n: number) => (view === "month" ? shiftMonth(n) : view === "day" ? goDay(addDays(day, n)) : setWeek((w) => addDays(w, 7 * n)));
  const title =
    view === "month"
      ? new Date(`${month}-01T12:00:00`).toLocaleDateString("en-AU", { month: "long", year: "numeric" })
      : view === "day"
        ? new Date(`${day}T12:00:00`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })
        : `Week of ${dateLabel(query.data?.monday ?? week)}`;
  const publish = useMutation({
    mutationFn: () => api.post<{ published: number; notified: number }>("/employer/roster/publish-week", { week: query.data?.monday ?? week, workplaceId: ws }),
    onSuccess: (r) => {
      toast.success(`Published ${r.published} shifts · ${r.notified} people notified`);
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const d = query.data;
  if (overview.data && !overview.data.workspace) {
    return (
      <Screen>
        <Text color="muted">Create a workspace on the Home tab first.</Text>
      </Screen>
    );
  }
  return (
    <Screen onRefresh={() => Promise.all([query.refetch(), ...monthQueries.map((q) => q.refetch())])}>
      <VStack gap={space.lg}>
        <Hero>
          <HStack gap={space.sm} style={{ justifyContent: "space-between" }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Previous ${view === "list" ? "week" : view}`} onPress={() => step(-1)} hitSlop={12} style={styles.navBtn}>
              <ChevronLeft color="#FFFFFF" size={20} />
            </Pressable>
            <VStack gap={2} style={{ flex: 1, alignItems: "center" }}>
              <Text variant="caption" weight="700" color="heroMuted">
                ROSTER
              </Text>
              <Text variant="title3" weight="800" style={{ color: "#FFFFFF" }} numberOfLines={1} adjustsFontSizeToFit>
                {title}
              </Text>
            </VStack>
            <Pressable accessibilityRole="button" accessibilityLabel={`Next ${view === "list" ? "week" : view}`} onPress={() => step(1)} hitSlop={12} style={styles.navBtn}>
              <ChevronRight color="#FFFFFF" size={20} />
            </Pressable>
          </HStack>
          {d ? (
            <HStack gap={space.sm} style={{ marginTop: space.lg }}>
              <HeroStat value={String(d.days.reduce((t, x) => t + x.shifts.filter((y) => y.status !== "cancelled").length, 0))} label="shifts" />
              <HeroStat value={hoursLabel(d.paidMinutes)} label="paid" />
              <HeroStat value={d.cost && d.paidMinutes > 0 ? dollars(d.cost.totalCents) : "—"} label={d.sales?.wagePercent != null ? `${d.sales.wagePercent}% of sales` : "wages + super"} />
            </HStack>
          ) : null}
          {d?.canEdit ? (
            <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
              <HeroButton label="Auto-roster" solid icon={<Sparkles size={15} color="#04332B" />} onPress={() => router.push("/teams/schedule/auto")} />
              <HeroButton label="Add shift" icon={<Plus size={15} color="#FFFFFF" />} onPress={() => router.push(`/teams/schedule/new?week=${d.monday}`)} />
              {d.canPublish && d.draftCount ? (
                <HeroButton
                  label={`Publish ${d.draftCount}`}
                  icon={<Send size={15} color="#FFFFFF" />}
                  onPress={() =>
                    Alert.alert("Publish this week?", `${d.draftCount} draft shifts will be published. Each person rostered gets one notification.`, [
                      { text: "Cancel", style: "cancel" },
                      { text: "Publish", onPress: () => publish.mutate() },
                    ])
                  }
                />
              ) : null}
            </HStack>
          ) : null}
        </Hero>
        {d?.cost?.missingRate.length ? (
          <Text color="muted" variant="footnote" style={{ paddingHorizontal: space.xs }}>
            {`${d.cost.missingRate.length} ${d.cost.missingRate.length === 1 ? "person has" : "people have"} no pay rate (${d.cost.missingRate
              .map((m) => m.name)
              .slice(0, 3)
              .join(", ")}), so wages are an underestimate. Add it in Employees.`}
          </Text>
        ) : null}
        {d?.draftCount ? (
          <Text variant="footnote" color="muted" style={{ paddingHorizontal: space.xs }}>
            {d.draftCount} draft shift{d.draftCount === 1 ? "" : "s"} not sent to staff yet. Check them below, then publish.
          </Text>
        ) : null}
        {query.isPending && ws ? <SkeletonList rows={4} /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        <SegmentedControl
          accessibilityLabel="Roster view"
          value={view}
          onChange={(v) => {
            if (v === "day" && (day < week || day > addDays(week, 6))) setDay(week);
            if (v === "month") setMonth((day >= week && day <= addDays(week, 6) ? day : week).slice(0, 7));
            setView(v);
          }}
          segments={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
            { value: "list", label: "List" },
          ]}
        />
        {view === "day" && d ? (
          <>
            <HStack gap={6} style={{ justifyContent: "space-between" }}>
              {Array.from({ length: 7 }, (_, i) => addDays(d.monday, i)).map((date) => {
                const sel = date === day;
                const has = d.days.find((x) => x.date === date)?.shifts.some((x) => x.status !== "cancelled");
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityState={{ selected: sel }}
                    accessibilityLabel={new Date(`${date}T12:00:00`).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
                    onPress={() => setDay(date)}
                    style={[styles.dayPill, sel && styles.dayPillOn]}
                  >
                    <Text variant="caption" weight="700" style={{ color: sel ? "#FFFFFF" : undefined }} color={sel ? undefined : "muted"}>
                      {new Date(`${date}T12:00:00`).toLocaleDateString("en-AU", { weekday: "narrow" })}
                    </Text>
                    <Text variant="headline" weight="800" style={{ color: sel ? "#FFFFFF" : undefined }}>
                      {Number(date.slice(8))}
                    </Text>
                    <View style={[styles.dayDot, { opacity: has ? 1 : 0, backgroundColor: sel ? "#FFFFFF" : "#0A6BF0" }]} />
                  </Pressable>
                );
              })}
            </HStack>
            <DayRoster day={d.days.find((x) => x.date === day)} timezone={d.timezone} />
          </>
        ) : null}
        {view === "week" && d ? <RosterCalendar days={d.days} timezone={d.timezone} /> : null}
        {view === "month" ? (
          monthQueries.some((q) => q.isPending) && !monthDays.length ? (
            <SkeletonList rows={3} />
          ) : (
            <MonthRoster
              month={month}
              days={monthDays}
              onPickDay={(date) => {
                goDay(date);
                setView("day");
              }}
            />
          )
        ) : null}
        {view === "list" &&
          d?.days.map((day) => (
            <Section key={day.date} title={`${dateLabel(day.date)}${day.shifts.length ? ` · ${day.shifts.length}` : ""}`}>
              {day.shifts.length ? (
                day.shifts.map((s) => <ShiftCard key={s.shiftId} shift={s} tz={d.timezone} />)
              ) : (
                <Text color="muted" variant="footnote">
                  No shifts
                </Text>
              )}
            </Section>
          ))}
      </VStack>
    </Screen>
  );
}

function ShiftCard({ shift, tz }: { shift: TeamsShift; tz: string }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push(`/teams/schedule/${shift.shiftId}`)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Card>
        <VStack gap={space.xs}>
          <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
            <Text variant="headline">
              {timeIn(shift.startsAt, tz)} – {timeIn(shift.endsAt, tz)}
            </Text>
            <HStack gap={space.xs}>
              {shift.status === "draft" ? <Badge label="Draft" tone="neutral" showIcon={false} /> : null}
              {shift.open ? <Badge label={`${shift.open} open`} tone="warning" showIcon={false} /> : null}
            </HStack>
          </HStack>
          <Text color="muted" variant="footnote">
            {shift.roleTitle}
          </Text>
          {shift.people.map((p) => (
            <Text key={p.assignmentId} variant="subhead" style={{ color: p.status === "confirmed" ? colors.foreground : colors.muted }}>
              {p.name} · {STATUS_LABEL[p.status] ?? p.status} · {hoursLabel(p.paidMinutes)}
            </Text>
          ))}
        </VStack>
      </Card>
    </Pressable>
  );
}

function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="headline" weight="800" style={{ color: "#FFFFFF" }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" color="heroMuted" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  navBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  dayPill: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 14, gap: 1 },
  dayPillOn: { backgroundColor: "#0A6BF0" },
  dayDot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  stat: { flex: 1, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 16, paddingVertical: 10, paddingHorizontal: 10, gap: 2 },
});
