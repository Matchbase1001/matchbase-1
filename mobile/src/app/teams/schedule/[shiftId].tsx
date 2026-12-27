import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Repeat, Send, Trash2, UserMinus, UserPlus, X } from "lucide-react-native";
import { useState } from "react";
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
  // Whose place is being swapped, if any. The list below then replaces them in one step.
  const [replacing, setReplacing] = useState<{ assignmentId: string; version: number; name: string; employeeId: string } | null>(null);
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
                  {sched.canEdit && ["proposed", "accepted", "confirmed"].includes(p.status) ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button
                          label={replacing?.assignmentId === p.assignmentId ? "Choose below…" : "Replace"}
                          size="small"
                          variant="secondary"
                          icon={Repeat}
                          onPress={() => setReplacing(replacing?.assignmentId === p.assignmentId ? null : { assignmentId: p.assignmentId, version: p.version, name: p.name, employeeId: p.employeeId })}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          label="Remove"
                          size="small"
                          variant="destructive"
                          icon={UserMinus}
                          onPress={() =>
                            Alert.alert(
                              `Take ${p.name} off this shift?`,
                              shift.status === "published" ? "They'll be told they're no longer on it, and the spot opens up." : "The spot opens up. It's a draft, so nobody is told.",
                              [
                                { text: "Keep", style: "cancel" },
                                {
                                  text: "Remove",
                                  style: "destructive",
                                  onPress: () =>
                                    act.mutate(() => api.post(`/employer/teams/assignments/${p.assignmentId}/remove`, { version: p.version }), {
                                      onSuccess: () => toast.success(`${p.name} is off this shift`),
                                    }),
                                },
                              ],
                            )
                          }
                        />
                      </View>
                    </HStack>
                  ) : null}
                  {p.status === "accepted" && sched.canEdit ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" size="small" icon={Check} onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${p.assignmentId}/confirm`, { version: p.version }))} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          label="Decline"
                          size="small"
                          variant="destructive"
                          icon={X}
                          onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${p.assignmentId}/decline`, { version: p.version }))}
                        />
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

        {sched.canEdit && (shift.open > 0 || replacing) ? (
          <Section
            title={replacing ? `Replace ${replacing.name} with` : "Who can fill it"}
            footer={replacing ? `${replacing.name} comes off the shift and the person you pick gets it to accept.` : "They get the shift to accept. People marked can't-work are listed last."}
          >
            {options.isPending ? <SkeletonList rows={2} /> : null}
            {(options.data?.options ?? [])
              .filter((o) => !replacing || o.employeeId !== replacing.employeeId)
              .slice(0, 25)
              .map((o) => (
                <ListRow
                  key={o.employeeId}
                  title={o.name}
                  subtitle={
                    o.fatal ? o.reason : o.status === "eligible_full" ? "Free for the whole shift" : o.status === "eligible_partial" ? "Free for part of it" : o.reason || "Availability not confirmed"
                  }
                  icon={UserPlus}
                  disabled={o.fatal || act.isPending}
                  onPress={() =>
                    replacing
                      ? act.mutate(() => api.post(`/employer/teams/assignments/${replacing.assignmentId}/remove`, { version: replacing.version, replaceWith: o.employeeId }), {
                          onSuccess: () => {
                            toast.success(`Swapped ${replacing.name} for ${o.name}`);
                            setReplacing(null);
                          },
                        })
                      : act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/assign`, { employeeId: o.employeeId, revision: options.data?.revision }), {
                          onSuccess: () => toast.success(`Offered to ${o.name}`),
                        })
                  }
                />
              ))}
          </Section>
        ) : null}

        {sched.canPublish && shift.status === "draft" ? (
          <Button
            label="Publish this shift"
            icon={Send}
            loading={act.isPending}
            onPress={() => act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/publish`, {}), { onSuccess: () => toast.success("Published") })}
          />
        ) : null}
        {sched.canEdit ? (
          <Button
            label={shift.status === "draft" ? "Delete draft shift" : "Cancel shift"}
            variant="destructive"
            icon={Trash2}
            onPress={() =>
              Alert.alert(
                shift.status === "draft" ? "Delete this draft?" : "Cancel this shift?",
                shift.status === "draft" ? "Nobody has been told about it yet." : "Everyone on it is told it's cancelled.",
                [
                  { text: "Keep", style: "cancel" },
                  {
                    text: shift.status === "draft" ? "Delete" : "Cancel shift",
                    style: "destructive",
                    onPress: () => act.mutate(() => api.post(`/employer/teams/shifts/${shift.shiftId}/cancel`, { draft: shift.status === "draft" }), { onSuccess: () => router.back() }),
                  },
                ],
              )
            }
          />
        ) : null}
      </VStack>
    </Screen>
  );
}
