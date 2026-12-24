import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CheckCheck, X } from "lucide-react-native";
import { Alert, Platform, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { hoursLabel } from "@/api/roster";
import { TEAMS_KEY, dayIn, timeIn, useTeamsApprovals, useTeamsOverview } from "@/api/teams";
import { Badge, Banner, Button, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { useActiveWorkspaceId, useTeamsWorkspace } from "@/lib/area";
import { space } from "@/theme";

const LEAVE_LABEL: Record<string, string> = { annual: "Annual leave", sick: "Sick leave", carers: "Carer's leave", unpaid: "Unpaid leave", other: "Time off" };

export default function Approvals() {
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const overview = useTeamsOverview(remembered);
  const ws = useActiveWorkspaceId(overview.data?.workspace?.id);
  const query = useTeamsApprovals(ws);
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: TEAMS_KEY }),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const d = query.data;
  const total = d ? d.shifts.length + d.leave.length + d.timesheets.length : 0;
  return (
    <Screen onRefresh={() => query.refetch()}>
      <VStack gap={space.lg}>
        {query.isPending ? <SkeletonList rows={4} /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        {d && !total ? <Banner icon={CheckCheck} tone="positive" title="All caught up" body="Shifts, leave and timesheets waiting for you show up here." /> : null}

        {d?.shifts.length ? (
          <Section title={`Shifts · ${d.shifts.length}`} footer={`Picked up or accepted by staff. Over ${d.approvalHours ?? 38} hours in a week always needs you.`}>
            {d.shifts.map((s) => (
              <Card key={s.assignmentId}>
                <VStack gap={space.xs}>
                  <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                    <Text variant="headline">{s.name}</Text>
                    {s.weekPaidMinutes > (d.approvalHours ?? 38) * 60 ? <Badge label={`${hoursLabel(s.weekPaidMinutes)} this week`} tone="warning" /> : null}
                  </HStack>
                  <Text color="muted" variant="footnote">
                    {dayIn(s.startsAt, s.timezone)} · {timeIn(s.startsAt, s.timezone)} – {timeIn(s.endsAt, s.timezone)} · {s.roleTitle} · {hoursLabel(s.paidMinutes)} paid
                  </Text>
                  {d.canEdit ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" size="small" icon={Check} disabled={act.isPending} onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${s.assignmentId}/confirm`, { version: s.version }))} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button label="Decline" size="small" variant="destructive" icon={X} disabled={act.isPending} onPress={() => act.mutate(() => api.post(`/employer/teams/assignments/${s.assignmentId}/decline`, { version: s.version }))} />
                      </View>
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            ))}
          </Section>
        ) : null}

        {d?.leave.length ? (
          <Section title={`Leave · ${d.leave.length}`}>
            {d.leave.map((l) => (
              <Card key={l.leaveId}>
                <VStack gap={space.xs}>
                  <Text variant="headline">{l.name}</Text>
                  <Text color="muted" variant="footnote">
                    {LEAVE_LABEL[l.kind] ?? l.kind} · {dayIn(l.startsAt, d.workspace?.timezone ?? "Australia/Melbourne")} – {dayIn(l.endsAt, d.workspace?.timezone ?? "Australia/Melbourne")}
                    {l.note ? ` · "${l.note}"` : ""}
                  </Text>
                  {d.canEdit ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" size="small" icon={Check} disabled={act.isPending} onPress={() => act.mutate(() => api.post(`/employer/teams/leave/${l.leaveId}/decide`, { approve: true }))} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button label="Decline" size="small" variant="destructive" icon={X} disabled={act.isPending} onPress={() => act.mutate(() => api.post(`/employer/teams/leave/${l.leaveId}/decide`, { approve: false }))} />
                      </View>
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            ))}
          </Section>
        ) : null}

        {d?.timesheets.length ? (
          <Section title={`Timesheets · ${d.timesheets.length}`} footer="Approved hours go to your payroll export on the website.">
            {d.canApproveTime ? (
              <Button
                label={`Approve all ${d.timesheets.length}`}
                icon={CheckCheck}
                loading={act.isPending}
                onPress={() =>
                  act.mutate(() => api.post<{ approved: number }>("/employer/teams/timesheets/approve", { ids: d.timesheets.map((t) => t.timesheetId) }), {
                    onSuccess: () => toast.success("Timesheets approved"),
                  })
                }
              />
            ) : null}
            {d.timesheets.map((t) => (
              <Card key={t.timesheetId}>
                <VStack gap={space.xs}>
                  <Text variant="headline">{t.name}</Text>
                  <Text color="muted" variant="footnote">
                    {dayIn(t.startsAt, t.timezone)} · {timeIn(t.startsAt, t.timezone)} – {timeIn(t.endsAt, t.timezone)} · {hoursLabel(t.paidMinutes)} paid · {t.source === "attendance" ? "from clock-in" : t.source === "roster" ? "from roster" : "entered"}
                  </Text>
                  {d.canApproveTime ? (
                    <HStack gap={space.sm}>
                      <View style={{ flex: 1 }}>
                        <Button label="Approve" size="small" icon={Check} disabled={act.isPending} onPress={() => act.mutate(() => api.post("/employer/teams/timesheets/approve", { ids: [t.timesheetId] }))} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          label="Send back"
                          size="small"
                          variant="destructive"
                          disabled={act.isPending}
                          onPress={() => {
                            const send = (reason: string) => act.mutate(() => api.post(`/employer/teams/timesheets/${t.timesheetId}/return`, { reason }));
                            if (Platform.OS === "ios") {
                              Alert.prompt("What needs fixing?", "They'll see this and can correct the hours.", (reason) => {
                                if (reason && reason.trim().length >= 3) send(reason.trim());
                              });
                            } else {
                              Alert.alert("Send these hours back?", "They'll be asked to check and correct them.", [
                                { text: "Cancel", style: "cancel" },
                                { text: "Send back", style: "destructive", onPress: () => send("Please check these hours") },
                              ]);
                            }
                          }}
                        />
                      </View>
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            ))}
          </Section>
        ) : null}
      </VStack>
    </Screen>
  );
}
