import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight, Plus, Send, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { dollars, STATUS_LABEL, TEAMS_KEY, timeIn, useTeamsOverview, useTeamsSchedule, type TeamsShift } from "@/api/teams";
import { Badge, Card, ErrorState, Hero, HeroButton, HStack, Screen, Section, SegmentedControl, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { RosterCalendar } from "@/components/teams/roster-calendar";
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
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const query = useTeamsSchedule(ws, week);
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
    <Screen onRefresh={() => query.refetch()}>
      <VStack gap={space.lg}>
        <Hero>
          <HStack gap={space.sm} style={{ justifyContent: "space-between" }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous week" onPress={() => setWeek((w) => addDays(w, -7))} hitSlop={12} style={styles.navBtn}>
              <ChevronLeft color="#FFFFFF" size={20} />
            </Pressable>
            <VStack gap={2} style={{ flex: 1, alignItems: "center" }}>
              <Text variant="caption" weight="700" color="heroMuted">
                ROSTER
              </Text>
              <Text variant="title3" weight="800" style={{ color: "#FFFFFF" }}>
                Week of {dateLabel(d?.monday ?? week)}
              </Text>
            </VStack>
            <Pressable accessibilityRole="button" accessibilityLabel="Next week" onPress={() => setWeek((w) => addDays(w, 7))} hitSlop={12} style={styles.navBtn}>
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
              .join(", ")}), so wages are an underestimate. Add it in People.`}
          </Text>
        ) : null}
        {d?.draftCount ? (
          <Text variant="footnote" color="muted" style={{ paddingHorizontal: space.xs }}>
            {d.draftCount} draft shift{d.draftCount === 1 ? "" : "s"} not sent to staff yet. Check them below, then publish.
          </Text>
        ) : null}
        {query.isPending && ws ? <SkeletonList rows={4} /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        {d ? (
          <SegmentedControl
            accessibilityLabel="Roster view"
            value={view}
            onChange={setView}
            segments={[
              { value: "calendar", label: "Calendar" },
              { value: "list", label: "List" },
            ]}
          />
        ) : null}
        {d && view === "calendar" ? <RosterCalendar days={d.days} timezone={d.timezone} /> : null}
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
  stat: { flex: 1, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 16, paddingVertical: 10, paddingHorizontal: 10, gap: 2 },
});
