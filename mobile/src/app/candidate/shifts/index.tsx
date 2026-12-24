import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, CalendarX2, Check, Trash2, X } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useClockStatus } from "@/api/clock";
import { ClockContent } from "@/app/candidate/clock";
import {
  clock,
  dateLabel,
  hoursLabel,
  localDate,
  SHIFTS_KEY,
  UNAVAILABLE_KEY,
  useMyShifts,
  useUnavailable,
  type MyShift,
  type UnavailableEmployment,
  type UnavailableEntry,
} from "@/api/roster";
import { Badge, Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Screen, SegmentedControl, Section, SkeletonList, Stepper, SwitchRow, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";

type Tab = "clock" | "shifts" | "unavailable";

export default function ShiftsScreen() {
  const [tab, setTab] = useState<Tab>("clock");
  const shifts = useMyShifts();
  const unavailable = useUnavailable();
  const clockStatus = useClockStatus();
  return (
    <Screen onRefresh={() => Promise.all([shifts.refetch(), unavailable.refetch(), clockStatus.refetch()])}>
      <VStack gap={space.lg}>
        <SegmentedControl<Tab>
          accessibilityLabel="Clock, shifts or dates you can't work"
          value={tab}
          onChange={setTab}
          segments={[
            { value: "clock", label: "Clock" },
            { value: "shifts", label: "My shifts" },
            { value: "unavailable", label: "Can't work" },
          ]}
        />
        {tab === "clock" ? <ClockContent /> : tab === "shifts" ? <ShiftList query={shifts} /> : <UnavailableList query={unavailable} />}
      </VStack>
    </Screen>
  );
}

function shiftTime(s: MyShift) {
  const fmt = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: s.timezone });
  const day = new Date(s.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: s.timezone });
  return { day, range: `${fmt(s.startsAt)} – ${fmt(s.endsAt)}` };
}

function ShiftList({ query }: { query: ReturnType<typeof useMyShifts> }) {
  const toast = useToast();
  const qc = useQueryClient();
  const respond = useMutation({
    mutationFn: (args: { id: string; accept: boolean }) => api.post(`/employee/shifts/${encodeURIComponent(args.id)}/respond`, { accept: args.accept }),
    onSuccess: (_d, args) => {
      toast.success(args.accept ? "Shift accepted" : "Shift declined");
      void qc.invalidateQueries({ queryKey: SHIFTS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (query.isPending) return <SkeletonList rows={3} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.shifts;
  if (!list.length) return <Banner icon={CalendarDays} title="No shifts yet" body="When your employer publishes a roster, your shifts appear here. Pull down to check again." />;
  return (
    <VStack gap={space.md}>
      {list.map((s) => {
        const t = shiftTime(s);
        const busy = respond.isPending && respond.variables?.id === s.assignmentId;
        return (
          <Card key={s.assignmentId}>
            <VStack gap={space.xs}>
              <HStack gap={space.sm} style={{ alignItems: "center", justifyContent: "space-between" }}>
                <Text variant="headline">{t.day}</Text>
                <Badge
                  label={s.status === "proposed" ? "Waiting for you" : s.status === "accepted" ? "Accepted" : "Confirmed"}
                  tone={s.status === "proposed" ? "warning" : "positive"}
                />
              </HStack>
              <Text variant="title3">{t.range}</Text>
              <Text color="muted" variant="subhead">
                {s.roleTitle} · {s.workplaceLabel}
              </Text>
              <Text variant="footnote">
                {hoursLabel(s.paidMinutes)} paid hours
                {s.unpaidBreakMinutes ? ` · ${s.unpaidBreakMinutes} min unpaid break` : ""}
                {s.paidBreakMinutes ? ` · ${s.paidBreakMinutes} min paid break` : ""}
              </Text>
              {s.status === "proposed" ? (
                <HStack gap={space.sm} style={{ marginTop: space.sm }}>
                  <View style={{ flex: 1 }}>
                    <Button label="Accept" icon={Check} loading={busy && respond.variables?.accept} disabled={respond.isPending} onPress={() => respond.mutate({ id: s.assignmentId, accept: true })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label="Decline" variant="destructive" icon={X} disabled={respond.isPending} onPress={() => respond.mutate({ id: s.assignmentId, accept: false })} />
                  </View>
                </HStack>
              ) : null}
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}

function UnavailableList({ query }: { query: ReturnType<typeof useUnavailable> }) {
  if (query.isPending) return <SkeletonList rows={2} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.employments;
  if (!list.length) return <Banner icon={CalendarX2} title="You're not on a team yet" body="When an employer adds you, you can block dates you can't work here." />;
  return (
    <VStack gap={space.lg}>
      {list.map((e) => (
        <UnavailableEditor key={e.employmentId} employment={e} showName={list.length > 1} />
      ))}
    </VStack>
  );
}

function UnavailableEditor({ employment, showName }: { employment: UnavailableEmployment; showName: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const days = useMemo(() => {
    const out: string[] = [];
    const now = new Date();
    for (let i = 0; i < 90; i++) out.push(localDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)));
    return out;
  }, []);
  const [date, setDate] = useState<string | null>(null);
  const [wholeDay, setWholeDay] = useState(true);
  const [from, setFrom] = useState(9 * 60);
  const [to, setTo] = useState(13 * 60);
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: (entries: UnavailableEntry[]) => api.put<{ count: number }>("/employee/unavailable", { employmentId: employment.employmentId, entries }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: UNAVAILABLE_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const sorted = [...employment.entries].sort((a, b) => a.date.localeCompare(b.date) || (a.startMinutes ?? 0) - (b.startMinutes ?? 0));
  const badTime = !wholeDay && to <= from;

  return (
    <Section title={showName ? employment.orgName : "Dates you can't work"} footer="You won't be rostered on these days or hours.">
      <Card>
        <VStack gap={space.md}>
          <Text variant="subhead" weight="600">
            Pick a day
          </Text>
          <ChipBar>
            {days.map((d) => (
              <Chip key={d} label={dateLabel(d)} selected={date === d} onPress={() => setDate(d === date ? null : d)} />
            ))}
          </ChipBar>
          <SwitchRow title="Whole day" value={wholeDay} onValueChange={setWholeDay} />
          {!wholeDay ? (
            <VStack gap={space.sm}>
              <Stepper label="From" value={from} onChange={setFrom} min={0} max={23 * 60 + 30} step={30} format={clock} />
              <Stepper label="To" value={to} onChange={setTo} min={30} max={24 * 60} step={30} format={(m) => (m === 1440 ? "midnight" : clock(m))} />
              {badTime ? (
                <Text color="dangerFg" variant="footnote">
                  The end time must be after the start time.
                </Text>
              ) : null}
            </VStack>
          ) : null}
          <TextField label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Uni exam" maxLength={120} />
          <Button
            label="Add"
            loading={save.isPending}
            disabled={!date || badTime || save.isPending}
            onPress={() => {
              if (!date) return;
              const entry: UnavailableEntry = wholeDay ? { date, note } : { date, startMinutes: from, endMinutes: to, note };
              save.mutate([...employment.entries, entry], {
                onSuccess: () => {
                  toast.success("Saved");
                  setDate(null);
                  setNote("");
                },
              });
            }}
          />
        </VStack>
      </Card>
      {sorted.map((e, i) => (
        <Card key={`${e.date}-${e.startMinutes ?? "day"}-${i}`}>
          <HStack gap={space.sm} style={{ alignItems: "center" }}>
            <View style={{ flex: 1 }}>
              <Text variant="headline">{dateLabel(e.date)}</Text>
              <Text color="muted" variant="subhead">
                {e.startMinutes == null ? "Whole day" : `${clock(e.startMinutes)} – ${e.endMinutes === 1440 ? "midnight" : clock(e.endMinutes ?? 0)}`}
                {e.note ? ` · ${e.note}` : ""}
              </Text>
            </View>
            <View style={{ width: 110 }}>
              <Button
                label="Remove"
                size="small"
                variant="destructive"
                icon={Trash2}
                disabled={save.isPending}
                onPress={() => save.mutate(sorted.filter((_, j) => j !== i), { onSuccess: () => toast.success("Removed") })}
              />
            </View>
          </HStack>
        </Card>
      ))}
    </Section>
  );
}
