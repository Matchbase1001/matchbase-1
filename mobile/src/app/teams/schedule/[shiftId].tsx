import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Send, Trash2, UserPlus, X } from "lucide-react-native";
import { Alert, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { hoursLabel, mondayOf } from "@/api/roster";
import { STATUS_LABEL, TEAMS_KEY, dayIn, timeIn, useShiftOptions, useTeamsOverview, useTeamsSchedule, type TeamsShift } from "@/api/teams";
import { Badge, Button, Card, HStack, ListRow, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { useActiveWorkspaceId, useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";

/** One shift: who is on it, fill an open spot, publish or cancel. */
export default function ShiftDetail() {
  const { shiftId, week } = useLocalSearchParams<{ shiftId: string; week?: string }>();
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const ws = useActiveWorkspaceId(overview.data?.workspace?.id);
  // The shift lives in some week; look through the cached weeks first, then this week.
  const cached = qc.getQueriesData<{ days: { shifts: TeamsShift[] }[]; timezone: string; canEdit: boolean; canPublish: boolean }>({ queryKey: [...TEAMS_KEY, "schedule"] });
  const hit = cached.map(([, v]) => v).find((v) => v?.days.some((d) => d.shifts.some((s) => s.shiftId === shiftId)));
  const fallback = useTeamsSchedule(hit ? undefined : ws, week ?? mondayOf(new Date()));
  const sched = hit ?? fallback.data;
  const shift = sched?.days.flatMap((d) => d.shifts).find((s) => s.shiftId === shiftId);
  const options = useShiftOptions(shiftId);
  const refresh = () => void qc.invalidateQueries({ queryKey: TEAMS_KEY });
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => refresh(),
    onError: (err) => toast.error(errorMessage(err)),
  });

  if (!shift || !sched) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  const tz = sched.timezone;
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Card>
          <VStack gap={space.xs}>
            <Text variant="title3">
              {dayIn(shift.startsAt, tz)} · {timeIn(shift.startsAt, tz)} – {timeIn(shift.endsAt, tz)}
            </Text>
            <Text color="muted">{shift.roleTitle}</Text>
            <HStack gap={space.xs}>
              <Badge label={STATUS_LABEL[shift.status] ?? shift.status} tone={shift.status === "published" ? "positive" : "neutral"} showIcon={false} />
              {shift.open ? <Badge label={`${shift.open} open`} tone="warning" showIcon={false} /> : null}
            </HStack>
          </VStack>
        </Card>

        <Section title="On this shift">
          {shift.people.length ? (
            shift.people.map((p) => (
              <Card key={p.assignmentId}>
                <VStack gap={space.xs}>
                  <Text variant="headline">{p.name}</Text>
                  <Text color="muted" variant="footnote">
                    {STATUS_LABEL[p.status] ?? p.status} · {hoursLabel(p.paidMinutes)} paid{p.unpaidBreakMinutes ? ` · ${p.unpaidBreakMinutes} min unpaid break` : ""}
                  </Text>
                  {p.status === "accepted" && sched.canEdit ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" size="small" icon={Check} onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${p.assignmentId}/confirm`, { version: p.version }))} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button label="Decline" size="small" variant="destructive" icon={X} onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${p.assignmentId}/decline`, { version: p.version }))} />
                      </View>
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            ))
          ) : (
            <Text color="muted">Nobody yet.</Text>
          )}
        </Section>

        {sched.canEdit && shift.open > 0 ? (
          <Section title="Who can fill it" footer="They get the shift to accept. People marked can't-work are listed last.">
            {options.isPending ? <SkeletonList rows={2} /> : null}
            {(options.data?.options ?? []).slice(0, 25).map((o) => (
              <ListRow
                key={o.employeeId}
                title={o.name}
                subtitle={o.fatal ? o.reason : o.status === "eligible_full" ? "Free for the whole shift" : o.status === "eligible_partial" ? "Free for part of it" : o.reason || "Availability not confirmed"}
                icon={UserPlus}
                disabled={o.fatal || act.isPending}
                onPress={() =>
                  act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/assign`, { employeeId: o.employeeId, revision: options.data?.revision }), {
                    onSuccess: () => toast.success(`Offered to ${o.name}`),
                  })
                }
              />
            ))}
          </Section>
        ) : null}

        {sched.canPublish && shift.status === "draft" ? (
          <Button label="Publish this shift" icon={Send} loading={act.isPending} onPress={() => act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/publish`, {}), { onSuccess: () => toast.success("Published") })} />
        ) : null}
        {sched.canEdit ? (
          <Button
            label={shift.status === "draft" ? "Delete draft shift" : "Cancel shift"}
            variant="destructive"
            icon={Trash2}
            onPress={() =>
              Alert.alert(shift.status === "draft" ? "Delete this draft?" : "Cancel this shift?", shift.status === "draft" ? "Nobody has been told about it yet." : "Everyone on it is told it's cancelled.", [
                { text: "Keep", style: "cancel" },
                {
                  text: shift.status === "draft" ? "Delete" : "Cancel shift",
                  style: "destructive",
                  onPress: () => act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/cancel`, { draft: shift.status === "draft" }), { onSuccess: () => router.back() }),
                },
              ])
            }
          />
        ) : null}
      </VStack>
    </Screen>
  );
}
