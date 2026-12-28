import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { CalendarX2, Mail, Phone, Save } from "lucide-react-native";
import { useState } from "react";
import { Linking } from "react-native";
import { api, errorMessage } from "@/api/client";
import { clock, dateLabel, hoursLabel } from "@/api/roster";
import { STATUS_LABEL, TEAMS_KEY, dayIn, timeIn, useTeamsPerson, type TeamsPerson } from "@/api/teams";
import { Banner, Button, Card, ChipBar, Chip, ErrorState, ListRow, Screen, Section, SegmentedControl, SkeletonList, Stepper, SwitchRow, Text, TextField, VStack, useToast } from "@/components/ui";
import { space } from "@/theme";

const ROLE_SUGGESTIONS = ["Manager", "Assistant manager", "Supervisor", "Part-time supervisor", "Team leader", "Sales assistant", "Team member"];

const DAYS = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"],
] as const;

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useTeamsPerson(id);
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
  return <PersonView key={query.data.id} p={query.data} />;
}

function PersonView({ p }: { p: TeamsPerson }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<"full_time" | "part_time" | "casual">((["full_time", "part_time", "casual"] as const).find((t) => t === p.type) ?? "casual");
  const [role, setRole] = useState(p.roleTitle ?? "");
  const [hasMin, setHasMin] = useState(p.minWeeklyHours != null || p.type === "full_time");
  const [min, setMin] = useState(p.minWeeklyHours ?? (p.type === "full_time" ? 38 : 10));
  const [hasMax, setHasMax] = useState(p.maxWeeklyHours != null);
  const [max, setMax] = useState(p.maxWeeklyHours ?? 38);
  const [rate, setRate] = useState(p.hourlyRateCents != null ? (p.hourlyRateCents / 100).toFixed(2) : "");
  const rateCents = rate.trim() === "" ? null : Math.round(Number(rate.replace(/[$,\s]/g, "")) * 100);
  const [payType, setPayType] = useState<"hourly" | "salary">(p.annualSalaryCents ? "salary" : "hourly");
  const [salary, setSalary] = useState(p.annualSalaryCents != null ? String(Math.round(p.annualSalaryCents / 100)) : "");
  const salaryCents = salary.trim() === "" ? null : Math.round(Number(salary.replace(/[$,\s]/g, "")) * 100);
  const badSalary = payType === "salary" && salaryCents != null && (!Number.isFinite(salaryCents) || salaryCents < 1_000_00 || salaryCents > 100_000_000);
  const badRate = payType === "hourly" && rateCents != null && (!Number.isFinite(rateCents) || rateCents <= 0 || rateCents > 100_000);
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/employer/teams/people/${p.id}`, {
        ...(role.trim() ? { roleTitle: role.trim() } : {}),
        employmentType: type,
        minWeeklyHours: hasMin ? min : null,
        maxWeeklyHours: hasMax ? max : null,
        ...(p.canEditRate ? (payType === "salary" ? { annualSalaryCents: salaryCents } : { hourlyRateCents: rateCents, annualSalaryCents: null }) : {}),
      }),
    onSuccess: () => {
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const bad = hasMin && hasMax && max < min;
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Card>
          <VStack gap={space.xs}>
            <Text variant="title2">{p.name}</Text>
            <Text color="muted">
              {p.roleTitle} · since {dateLabel(p.startDate.slice(0, 10))}
              {p.status === "onboarding" ? " · new starter" : ""}
            </Text>
            {p.fromApplication ? (
              <Text variant="footnote" color="muted">
                Hired through Matchbase. Contact details and availability came from their application.
              </Text>
            ) : null}
            {!p.hasLogin ? <Banner tone="warning" body="Not signed up yet. Send them an invite from Employees so they can see their shifts and clock in." /> : null}
          </VStack>
        </Card>
        <Section title="Contact">
          {p.mobile ? <ListRow title={p.mobile} subtitle="Call" icon={Phone} onPress={() => void Linking.openURL(`tel:${p.mobile!.replace(/\s/g, "")}`)} /> : null}
          <ListRow title={p.email} subtitle="Email" icon={Mail} onPress={() => void Linking.openURL(`mailto:${p.email}`)} />
        </Section>

        {p.reliability ? (
          <Section title="Reliability" footer="Last 90 days: turning up, clocking in on time, and not dropping shifts within 24 hours of the start.">
            <Card>
              <Text variant="headline">{p.reliability.score != null ? `${p.reliability.score}/100` : "New"}</Text>
              <Text variant="footnote" color="muted">
                {p.reliability.label}
              </Text>
            </Card>
          </Section>
        ) : null}
        {p.canEdit ? (
          <Section title="Role" footer="Shows on the roster and lets you filter by role, e.g. all managers.">
            <Card>
              <VStack gap={space.sm}>
                <TextField label="Role" value={role} onChangeText={setRole} placeholder="e.g. Manager" autoCapitalize="sentences" />
                <ChipBar>
                  {ROLE_SUGGESTIONS.map((r) => (
                    <Chip key={r} label={r} selected={role.trim().toLowerCase() === r.toLowerCase()} onPress={() => setRole(r)} />
                  ))}
                </ChipBar>
              </VStack>
            </Card>
          </Section>
        ) : null}
        {p.canEdit ? (
          <Section title="Type and hours" footer="The auto-roster gives at least the minimum when the roster needs it, and never goes over the maximum.">
            <Card>
              <VStack gap={space.sm}>
                <SegmentedControl<typeof type>
                  accessibilityLabel="Employment type"
                  value={type}
                  onChange={(v) => {
                    setType(v);
                    if (v === "full_time" && !hasMin) {
                      setHasMin(true);
                      setMin(38);
                    }
                  }}
                  segments={[
                    { value: "full_time", label: "Full time" },
                    { value: "part_time", label: "Part time" },
                    { value: "casual", label: "Casual" },
                  ]}
                />
                <SwitchRow title="Minimum hours a week" value={hasMin} onValueChange={setHasMin} />
                {hasMin ? <Stepper label="At least" value={min} onChange={setMin} min={0} max={80} step={1} format={(v) => `${v}h`} /> : null}
                <SwitchRow title="Maximum hours a week" value={hasMax} onValueChange={setHasMax} />
                {hasMax ? <Stepper label="No more than" value={max} onChange={setMax} min={1} max={80} step={1} format={(v) => `${v}h`} /> : null}
                {bad ? (
                  <Text color="dangerFg" variant="footnote">
                    The maximum can&apos;t be less than the minimum.
                  </Text>
                ) : null}
                {p.canEditRate ? (
                  <>
                    <SegmentedControl
                      accessibilityLabel="How they're paid"
                      value={payType}
                      onChange={setPayType}
                      segments={[
                        { value: "hourly", label: "Hourly rate" },
                        { value: "salary", label: "Annual salary" },
                      ]}
                    />
                    {payType === "hourly" ? (
                      <TextField
                        label="Base hourly rate ($)"
                        value={rate}
                        onChangeText={setRate}
                        keyboardType="decimal-pad"
                        placeholder="e.g. 26.55"
                        help="Before casual loading. Saturday, Sunday, after-6pm, public holiday and overtime rates are added from the award."
                        error={badRate ? "Enter an amount like 26.55" : undefined}
                      />
                    ) : (
                      <TextField
                        label="Annual salary ($)"
                        value={salary}
                        onChangeText={setSalary}
                        keyboardType="decimal-pad"
                        placeholder="e.g. 65000"
                        help={
                          salaryCents && !badSalary
                            ? `About $${Math.round(salaryCents / 52 / 100).toLocaleString("en-AU")} a week before tax, plus super. Paid the same each week.`
                            : "Paid the same each week (salary ÷ 52), plus super."
                        }
                        error={badSalary ? "Enter a yearly amount like 65000" : undefined}
                      />
                    )}
                  </>
                ) : p.annualSalaryCents ? (
                  <Text color="muted" variant="footnote">{`Salary $${Math.round(p.annualSalaryCents / 100).toLocaleString("en-AU")} a year`}</Text>
                ) : p.hourlyRateCents != null ? (
                  <Text color="muted" variant="footnote">{`Base rate $${(p.hourlyRateCents / 100).toFixed(2)} an hour`}</Text>
                ) : null}
                <Button label="Save" icon={Save} loading={save.isPending} disabled={bad || badRate || badSalary || save.isPending} onPress={() => save.mutate()} />
              </VStack>
            </Card>
          </Section>
        ) : null}

        <Section title={`Upcoming shifts · ${p.upcoming.length}`}>
          {p.upcoming.length ? (
            p.upcoming.map((s) => (
              <Card key={s.assignmentId}>
                <Text variant="headline">
                  {dayIn(s.startsAt, s.timezone)} · {timeIn(s.startsAt, s.timezone)} – {timeIn(s.endsAt, s.timezone)}
                </Text>
                <Text color="muted" variant="footnote">
                  {s.roleTitle} · {hoursLabel(s.paidMinutes)} paid · {s.shiftStatus === "draft" ? "Draft" : (STATUS_LABEL[s.status] ?? s.status)}
                </Text>
              </Card>
            ))
          ) : (
            <Text color="muted">No upcoming shifts.</Text>
          )}
        </Section>

        <Section title="Usually available">
          <Card>
            <VStack gap={2}>
              {p.availability ? (
                DAYS.map(([k, label]) => {
                  const d = p.availability!.days[k];
                  const text =
                    !d || d.status === "unknown"
                      ? "Not given"
                      : d.status === "unavailable"
                        ? "Not available"
                        : d.blocks.length
                          ? d.blocks.map((b) => `${clock(b.start)}–${b.end == null ? "late" : clock(b.end)}`).join(", ")
                          : "Any time";
                  return (
                    <Text key={k} variant="subhead">
                      {label}: <Text color="muted">{text}</Text>
                    </Text>
                  );
                })
              ) : (
                <Text color="muted">Not given yet.</Text>
              )}
            </VStack>
          </Card>
        </Section>

        {p.unavailable.length ? (
          <Section title="Can't work">
            {p.unavailable.map((u, i) => (
              <ListRow
                key={`${u.date}-${i}`}
                title={dateLabel(u.date)}
                subtitle={`${u.startMinutes == null ? "Whole day" : `${clock(u.startMinutes)} – ${clock(u.endMinutes ?? 0)}`}${u.note ? ` · ${u.note}` : ""}`}
                icon={CalendarX2}
                chevron={false}
              />
            ))}
          </Section>
        ) : null}
      </VStack>
    </Screen>
  );
}
