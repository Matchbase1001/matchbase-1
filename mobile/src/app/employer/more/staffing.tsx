import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTeamsWorkspace } from "@/lib/area";
import { Copy, Plus, Trash2 } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { clock, useStaffingPlan, type StaffingPlan, type StaffingPlanResponse, type Weekday } from "@/api/roster";
import { Banner, Button, Card, ErrorState, HStack, Screen, Section, SkeletonList, Stepper, SwitchRow, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

const DAYS: { key: Weekday; name: string }[] = [
  { key: "mon", name: "Monday" },
  { key: "tue", name: "Tuesday" },
  { key: "wed", name: "Wednesday" },
  { key: "thu", name: "Thursday" },
  { key: "fri", name: "Friday" },
  { key: "sat", name: "Saturday" },
  { key: "sun", name: "Sunday" },
];

const endLabel = (m: number) => (m >= 1440 ? "midnight" : clock(m));

function problemsOf(plan: StaffingPlan): string[] {
  const out: string[] = [];
  if (plan.maxShiftMinutes < plan.minShiftMinutes) out.push("The longest shift must be at least the shortest shift.");
  for (const d of DAYS) {
    const day = plan.days[d.key];
    if (day.open == null || day.close == null) continue;
    if (day.close <= day.open) out.push(`${d.name}: closing must be after opening.`);
    for (const n of day.needs) {
      if (n.end <= n.start) out.push(`${d.name}: each time must finish after it starts.`);
      else if (n.start < day.open || n.end > day.close) out.push(`${d.name}: ${clock(n.start)}–${endLabel(n.end)} is outside opening hours.`);
    }
  }
  return [...new Set(out)];
}

export default function StaffingScreen() {
  const params = useLocalSearchParams<{ workplaceId?: string }>();
  const remembered = useTeamsWorkspace();
  const query = useStaffingPlan(params.workplaceId ?? remembered);
  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={4} />
      </Screen>
    );
  }
  if (query.isError) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Screen>
    );
  }
  return <StaffingEditor key={query.data.workplaceId} data={query.data} />;
}

function StaffingEditor({ data }: { data: StaffingPlanResponse }) {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const [plan, setPlan] = useState<StaffingPlan>(() => structuredClone(data.plan));
  const save = useMutation({
    mutationFn: (next: StaffingPlan) => api.put<{ savedAt: string }>("/employer/staffing-plan", { workplaceId: data.workplaceId, plan: next }),
    onSuccess: () => {
      toast.success("Staff needed saved");
      void qc.invalidateQueries({ queryKey: ["employer"] });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const canEdit = data.canEdit;
  const problems = problemsOf(plan);
  const setDay = (d: Weekday, fn: (x: StaffingPlan["days"][Weekday]) => StaffingPlan["days"][Weekday]) => setPlan((p) => ({ ...p, days: { ...p.days, [d]: fn(p.days[d]) } }));

  return (
    <Screen>
      <VStack gap={space.lg}>
        <Text color="muted" variant="subhead">
          Set opening hours and how many people you need. Where two times overlap, the higher number is used.
        </Text>
        {!canEdit ? <Banner tone="warning" body="Your role can view staff needed but not change it." /> : null}
        <Section title="Shift length" footer="Defaults are 3 to 8 hours. Change them to suit your workplace.">
          <Card>
            <VStack gap={space.sm}>
              <Stepper label="Shortest shift" value={plan.minShiftMinutes} onChange={(v) => setPlan({ ...plan, minShiftMinutes: v })} min={60} max={720} step={30} format={(m) => `${m / 60}h`} />
              <Stepper label="Longest shift" value={plan.maxShiftMinutes} onChange={(v) => setPlan({ ...plan, maxShiftMinutes: v })} min={60} max={840} step={30} format={(m) => `${m / 60}h`} />
              <TextField label="Shift title" value={plan.roleTitle} onChangeText={(t) => setPlan({ ...plan, roleTitle: t })} maxLength={80} />
            </VStack>
          </Card>
        </Section>

        <Section title="Cancelling and extra hours" footer="Defaults are 24 hours and 38 hours. Picking up past the approval line waits for you to confirm it.">
          <Card>
            <VStack gap={space.sm}>
              <Stepper
                label="Staff can cancel up to"
                value={plan.cancelCutoffHours ?? 24}
                onChange={(v) => setPlan({ ...plan, cancelCutoffHours: v })}
                min={0}
                max={168}
                step={1}
                format={(h) => `${h}h before`}
              />
              <Stepper
                label="Approval needed over"
                value={plan.weeklyApprovalHours ?? 38}
                onChange={(v) => setPlan({ ...plan, weeklyApprovalHours: v })}
                min={1}
                max={80}
                step={1}
                format={(h) => `${h}h a week`}
              />
            </VStack>
          </Card>
        </Section>

        {DAYS.map((d) => {
          const day = plan.days[d.key];
          const open = day.open != null && day.close != null;
          return (
            <Section key={d.key} title={d.name}>
              <Card>
                <VStack gap={space.sm}>
                  <SwitchRow
                    title={open ? "Open" : "Closed"}
                    value={open}
                    disabled={!canEdit}
                    onValueChange={(on) => setDay(d.key, () => (on ? { open: 540, close: 1020, needs: [] } : { open: null, close: null, needs: [] }))}
                  />
                  {open ? (
                    <>
                      <Stepper label="Opens" value={day.open!} onChange={(v) => setDay(d.key, (x) => ({ ...x, open: v }))} min={0} max={1410} step={30} format={clock} />
                      <Stepper label="Closes" value={day.close!} onChange={(v) => setDay(d.key, (x) => ({ ...x, close: v }))} min={30} max={1440} step={30} format={endLabel} />
                      {day.needs.map((n, i) => (
                        <Card key={i}>
                          <VStack gap={space.xs}>
                            <Stepper label="From" value={n.start} onChange={(v) => setDay(d.key, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, start: v } : y)) }))} min={day.open!} max={day.close! - 30} step={30} format={clock} />
                            <Stepper label="To" value={n.end} onChange={(v) => setDay(d.key, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, end: v } : y)) }))} min={day.open! + 30} max={day.close!} step={30} format={endLabel} />
                            <Stepper label="People" value={n.people} onChange={(v) => setDay(d.key, (x) => ({ ...x, needs: x.needs.map((y, j) => (j === i ? { ...y, people: v } : y)) }))} min={1} max={200} step={1} />
                            <Button label="Remove time" size="small" variant="destructive" icon={Trash2} disabled={!canEdit} onPress={() => setDay(d.key, (x) => ({ ...x, needs: x.needs.filter((_, j) => j !== i) }))} />
                          </VStack>
                        </Card>
                      ))}
                      {!day.needs.length ? (
                        <VStack gap={space.xs}>
                          <Stepper
                            label="People needed all day"
                            value={1}
                            onChange={(v) => {
                              if (v !== 1) setDay(d.key, (x) => ({ ...x, needs: [{ start: x.open ?? 540, end: x.close ?? 1020, people: v }] }));
                            }}
                            min={1}
                            max={200}
                            step={1}
                          />
                          <Text variant="footnote" color="muted">
                            For the whole opening hours. Use Add time for busier periods.
                          </Text>
                        </VStack>
                      ) : null}
                      <HStack gap={space.sm}>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Add time"
                            size="small"
                            variant="secondary"
                            icon={Plus}
                            disabled={!canEdit}
                            onPress={() =>
                              setDay(d.key, (x) => {
                                const last = x.needs[x.needs.length - 1];
                                const start = last && last.end < (x.close ?? 1020) ? last.end : (x.open ?? 540);
                                return { ...x, needs: [...x.needs, { start, end: Math.min(x.close ?? 1020, start + 240), people: 1 }] };
                              })
                            }
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Copy to all days"
                            size="small"
                            variant="plain"
                            icon={Copy}
                            disabled={!canEdit}
                            onPress={() => setPlan((p) => ({ ...p, days: Object.fromEntries(DAYS.map((x) => [x.key, structuredClone(p.days[d.key])])) as StaffingPlan["days"] }))}
                          />
                        </View>
                      </HStack>
                    </>
                  ) : null}
                </VStack>
              </Card>
            </Section>
          );
        })}

        {problems.length ? <Banner tone="danger" body={problems.join("\n")} /> : null}
        {canEdit ? <Button label="Save staff needed" loading={save.isPending} disabled={save.isPending || problems.length > 0} onPress={() => save.mutate(plan)} /> : null}
      </VStack>
    </Screen>
  );
}
