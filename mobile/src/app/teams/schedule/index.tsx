import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { ChevronLeft, ChevronRight, Plus, Send, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { dollars, STATUS_LABEL, TEAMS_KEY, timeIn, useTeamsOverview, useTeamsSchedule, type TeamsShift } from "@/api/teams";
import { Badge, Button, Card, ErrorState, HStack, Screen, Section, SegmentedControl, SkeletonList, Text, useToast, VStack } from "@/components/ui";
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
  const { colors } = useTheme();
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
        <HStack gap={space.sm} style={{ alignItems: "center", justifyContent: "space-between" }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous week" onPress={() => setWeek((w) => addDays(w, -7))} hitSlop={12}>
            <ChevronLeft color={colors.primary} />
          </Pressable>
          <Text variant="headline">Week of {dateLabel(d?.monday ?? week)}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Next week" onPress={() => setWeek((w) => addDays(w, 7))} hitSlop={12}>
            <ChevronRight color={colors.primary} />
          </Pressable>
        </HStack>
        {d ? (
          <Text color="muted" variant="footnote">
            {d.days.reduce((t, x) => t + x.shifts.length, 0)} shifts · {hoursLabel(d.paidMinutes)} paid{d.draftCount ? ` · ${d.draftCount} not published` : ""}
          </Text>
        ) : null}
        {d?.cost && d.paidMinutes > 0 ? (
          <Card>
            <VStack gap={2}>
              <Text color="muted" variant="footnote">
                Estimated wages this week
              </Text>
              <Text variant="title3">
                {dollars(d.cost.totalCents)} <Text color="muted" variant="footnote">{`${dollars(d.cost.wagesCents)} + ${dollars(d.cost.superCents)} super`}</Text>
              </Text>
              <Text color="muted" variant="footnote">
                {d.cost.missingRate.length
                  ? `${d.cost.missingRate.length} ${d.cost.missingRate.length === 1 ? "person has" : "people have"} no hourly rate (${d.cost.missingRate.map((m) => m.name).slice(0, 3).join(", ")}). Add it in People.`
                  : "Includes award penalty rates and 12% super. An estimate, not approved pay."}
              </Text>
              {d.sales ? (
                <Text variant="footnote">{`${d.sales.wagePercent != null ? `${d.sales.wagePercent}% of` : "Sales:"} about ${dollars(d.sales.forecastCents)} sales this week (Square)${d.sales.wagePercent != null && d.sales.wagePercent > 22 ? ". High: check quiet hours." : ""}`}</Text>
              ) : null}
            </VStack>
          </Card>
        ) : null}
        {d?.canEdit ? (
          <HStack gap={space.sm}>
            <View style={{ flex: 1 }}>
              <Button label="Add shift" icon={Plus} variant="secondary" size="small" onPress={() => router.push(`/teams/schedule/new?week=${d.monday}`)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label="Auto-roster" icon={Sparkles} variant="secondary" size="small" onPress={() => router.push("/teams/schedule/auto")} />
            </View>
          </HStack>
        ) : null}
        {d?.canPublish && d.draftCount ? (
          <Button
            label={`Publish week (${d.draftCount})`}
            icon={Send}
            loading={publish.isPending}
            onPress={() =>
              Alert.alert("Publish this week?", `${d.draftCount} draft shifts will be published. Each person rostered gets one notification.`, [
                { text: "Cancel", style: "cancel" },
                { text: "Publish", onPress: () => publish.mutate() },
              ])
            }
          />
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
        {view === "list" && d?.days.map((day) => (
          <Section key={day.date} title={`${dateLabel(day.date)}${day.shifts.length ? ` · ${day.shifts.length}` : ""}`}>
            {day.shifts.length ? day.shifts.map((s) => <ShiftCard key={s.shiftId} shift={s} tz={d.timezone} />) : (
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
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/teams/schedule/${shift.shiftId}`)}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
    >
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
