import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, CalendarDays, CalendarPlus, CalendarX2, Check, Trash2, Users, X } from "lucide-react-native";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { SWAP_STATUS, SWAPS_KEY, type useMySwaps } from "@/api/swaps";
import {
  clock,
  dateLabel,
  hoursLabel,
  localDate,
  PICKUP_KEY,
  SHIFTS_KEY,
  UNAVAILABLE_KEY,
  useMyShifts,
  usePickupShifts,
  useUnavailable,
  type MyShift,
  type PickupShift,
  type UnavailableEmployment,
  type UnavailableEntry,
} from "@/api/roster";
import { Badge, Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Section, SkeletonList, Stepper, SwitchRow, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { locale, t } from "@/lib/i18n";

function shiftTime(s: Pick<MyShift, "startsAt" | "endsAt" | "timezone">) {
  const fmt = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: s.timezone });
  const day = new Date(s.startsAt).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", timeZone: s.timezone });
  return { day, range: `${fmt(s.startsAt)} – ${fmt(s.endsAt)}` };
}

export function ShiftList({ query }: { query: ReturnType<typeof useMyShifts> }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [now] = useState(() => Date.now());
  const respond = useMutation({
    mutationFn: (args: { id: string; accept: boolean }) => api.post(`/employee/shifts/${encodeURIComponent(args.id)}/respond`, { accept: args.accept }),
    onSuccess: (_d, args) => {
      toast.success(args.accept ? t("Shift accepted") : t("Shift declined"));
      void qc.invalidateQueries({ queryKey: SHIFTS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api.post<{ notified: number }>(`/employee/shifts/${encodeURIComponent(id)}/cancel`, {}),
    onSuccess: (r) => {
      toast.success(r.notified ? t("Shift cancelled. {n} teammates were told it's free.", { n: r.notified }) : t("Shift cancelled. Your manager was told."));
      void qc.invalidateQueries({ queryKey: SHIFTS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (query.isPending) return <SkeletonList rows={3} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.shifts;
  if (!list.length) return <Banner icon={CalendarDays} title={t("No shifts yet")} body={t("When your employer publishes a roster, your shifts appear here. Pull down to check again.")} />;
  return (
    <VStack gap={space.md}>
      {list.map((s) => {
        const st = shiftTime(s);
        const busy = respond.isPending && respond.variables?.id === s.assignmentId;
        return (
          <Card key={s.assignmentId}>
            <VStack gap={space.xs}>
              <HStack gap={space.sm} style={{ alignItems: "center", justifyContent: "space-between" }}>
                <Text variant="headline">{st.day}</Text>
                <Badge
                  label={s.status === "proposed" ? t("Waiting for you") : s.waitingForApproval ? t("Waiting for manager") : t("Confirmed")}
                  tone={s.status === "proposed" || s.waitingForApproval ? "warning" : "positive"}
                />
              </HStack>
              <Text variant="title3">{st.range}</Text>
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
                    <Button label={t("Accept")} icon={Check} loading={busy && respond.variables?.accept} disabled={respond.isPending} onPress={() => respond.mutate({ id: s.assignmentId, accept: true })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label={t("Decline")} variant="destructive" icon={X} disabled={respond.isPending} onPress={() => respond.mutate({ id: s.assignmentId, accept: false })} />
                  </View>
                </HStack>
              ) : null}
              {s.status !== "proposed" ? (
                <Button label={t("Shift details and team")} variant="secondary" size="small" icon={Users} onPress={() => router.push(`/work/schedule/shift/${s.assignmentId}`)} />
              ) : null}
              {s.status !== "proposed" && new Date(s.startsAt).getTime() > now ? (
                <Button label={t("Swap with a teammate")} variant="plain" size="small" icon={ArrowLeftRight} onPress={() => router.push(`/work/schedule/swap/${s.assignmentId}`)} />
              ) : null}
              {s.canCancel && s.status !== "proposed" ? (
                <Button
                  label={t("Can't work this shift")}
                  variant="plain"
                  size="small"
                  disabled={cancel.isPending}
                  onPress={() =>
                    Alert.alert(t("Cancel this shift?"), `${st.day} ${st.range}. Your manager is told and it opens for your team to pick up.`, [
                      { text: t("Keep shift"), style: "cancel" },
                      { text: t("Cancel shift"), style: "destructive", onPress: () => cancel.mutate(s.assignmentId) },
                    ])
                  }
                />
              ) : s.status !== "proposed" ? (
                <Text variant="footnote" color="muted">{t("Too close to the start to cancel here. Contact your manager.")}</Text>
              ) : null}
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}

export function PickupList({ query }: { query: ReturnType<typeof usePickupShifts> }) {
  const toast = useToast();
  const qc = useQueryClient();
  const take = useMutation({
    mutationFn: (p: PickupShift) => api.post<{ status: string; needsApproval: boolean }>(`/employee/pickup/${encodeURIComponent(p.shiftId)}`, { employmentId: p.employmentId }),
    onSuccess: (r) => {
      toast.success(r.needsApproval ? t("Requested. Your manager needs to approve it because of your weekly hours.") : t("Shift picked up. It's in your shifts."));
      void qc.invalidateQueries({ queryKey: PICKUP_KEY });
      void qc.invalidateQueries({ queryKey: SHIFTS_KEY });
    },
    onError: (err) => {
      toast.error(errorMessage(err));
      void qc.invalidateQueries({ queryKey: PICKUP_KEY });
    },
  });
  if (query.isPending) return <SkeletonList rows={2} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.shifts;
  if (!list.length) {
    return <Banner icon={CalendarPlus} title={t("No shifts to pick up")} body={t("When a teammate can't work a shift you're free for, you'll get a notification. First to pick it up gets it.")} />;
  }
  return (
    <VStack gap={space.md}>
      {list.map((p) => {
        const fmt = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: p.timezone });
        const day = new Date(p.startsAt).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short", timeZone: p.timezone });
        const busy = take.isPending && take.variables?.shiftId === p.shiftId;
        return (
          <Card key={p.shiftId}>
            <VStack gap={space.xs}>
              <HStack gap={space.sm} style={{ alignItems: "center", justifyContent: "space-between" }}>
                <Text variant="headline">{day}</Text>
                {p.needsApproval ? <Badge label={`Over ${p.approvalHours}h: needs approval`} tone="warning" /> : null}
              </HStack>
              <Text variant="title3">
                {fmt(p.startsAt)} – {fmt(p.endsAt)}
              </Text>
              <Text color="muted" variant="subhead">
                {p.roleTitle} · {p.workplaceLabel}
              </Text>
              <Text variant="footnote">
                {hoursLabel(p.paidMinutes)} paid · {hoursLabel(p.weekPaidMinutesAfter)} this week if you take it
              </Text>
              <View style={{ marginTop: space.sm }}>
                <Button label={p.needsApproval ? t("Ask to pick up") : t("Pick up shift")} icon={CalendarPlus} loading={busy} disabled={take.isPending} onPress={() => take.mutate(p)} />
              </View>
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}

export function UnavailableList({ query }: { query: ReturnType<typeof useUnavailable> }) {
  if (query.isPending) return <SkeletonList rows={2} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data.employments;
  if (!list.length) return <Banner icon={CalendarX2} title={t("You're not on a team yet")} body={t("When an employer adds you, you can block dates you can't work here.")} />;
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
    <Section title={showName ? employment.orgName : t("Dates you can't work")} footer={t("You won't be rostered on these days or hours.")}>
      <Card>
        <VStack gap={space.md}>
          <Text variant="subhead" weight="600">{t("Pick a day")}</Text>
          <ChipBar>
            {days.map((d) => (
              <Chip key={d} label={dateLabel(d)} selected={date === d} onPress={() => setDate(d === date ? null : d)} />
            ))}
          </ChipBar>
          <SwitchRow title={t("Whole day")} value={wholeDay} onValueChange={setWholeDay} />
          {!wholeDay ? (
            <VStack gap={space.sm}>
              <Stepper label={t("From")} value={from} onChange={setFrom} min={0} max={23 * 60 + 30} step={30} format={clock} />
              <Stepper label={t("To")} value={to} onChange={setTo} min={30} max={24 * 60} step={30} format={(m) => (m === 1440 ? "midnight" : clock(m))} />
              {badTime ? (
                <Text color="dangerFg" variant="footnote">{t("The end time must be after the start time.")}</Text>
              ) : null}
            </VStack>
          ) : null}
          <TextField label={t("Note (optional)")} value={note} onChangeText={setNote} placeholder={t("e.g. Uni exam")} maxLength={120} />
          <Button
            label={t("Add")}
            loading={save.isPending}
            disabled={!date || badTime || save.isPending}
            onPress={() => {
              if (!date) return;
              const entry: UnavailableEntry = wholeDay ? { date, note } : { date, startMinutes: from, endMinutes: to, note };
              save.mutate([...employment.entries, entry], {
                onSuccess: () => {
                  toast.success(t("Saved"));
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
                {e.startMinutes == null ? t("Whole day") : `${clock(e.startMinutes)} – ${e.endMinutes === 1440 ? "midnight" : clock(e.endMinutes ?? 0)}`}
                {e.note ? ` · ${e.note}` : ""}
              </Text>
            </View>
            <View style={{ width: 110 }}>
              <Button
                label={t("Remove")}
                size="small"
                variant="destructive"
                icon={Trash2}
                disabled={save.isPending}
                onPress={() =>
                  save.mutate(
                    sorted.filter((_, j) => j !== i),
                    { onSuccess: () => toast.success(t("Removed")) },
                  )
                }
              />
            </View>
          </HStack>
        </Card>
      ))}
    </Section>
  );
}

/** Swaps I asked for and swaps asked of me. */
export function SwapList({ query }: { query: ReturnType<typeof useMySwaps> }) {
  const toast = useToast();
  const qc = useQueryClient();
  const act = useMutation({
    mutationFn: (args: { id: string; path: string; body?: object }) => api.post(`/employee/swaps/${encodeURIComponent(args.id)}/${args.path}`, args.body ?? {}),
    onSuccess: (_d, args) => {
      toast.success(
        args.path === "withdraw" ? t("Swap request withdrawn") : args.body && "response" in args.body && args.body.response === "accept" ? t("Accepted — your manager approves it next") : t("Declined"),
      );
      void qc.invalidateQueries({ queryKey: SWAPS_KEY });
      void qc.invalidateQueries({ queryKey: SHIFTS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (query.isPending) return <SkeletonList rows={3} />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const list = query.data?.swaps ?? [];
  if (!list.length) return <Banner icon={ArrowLeftRight} title={t("No swaps")} body={t("Open a shift under My shifts and tap “Swap with a teammate” to ask someone to take it.")} />;
  return (
    <VStack gap={space.md}>
      {list.map((w) => {
        const st = SWAP_STATUS[w.status] ?? { label: w.status, tone: "neutral" as const };
        const when = shiftTime({ startsAt: w.startsAt, endsAt: w.endsAt, timezone: w.timezone });
        const incoming = w.direction === "incoming";
        return (
          <Card key={w.swapId}>
            <VStack gap={space.sm}>
              <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                <Text variant="headline">{when.day}</Text>
                <Badge label={incoming && w.status === "requested" ? t("Asked of you") : t(st.label)} tone={incoming && w.status === "requested" ? "warning" : st.tone} />
              </HStack>
              <Text>{when.range}</Text>
              <Text color="muted" variant="footnote">
                {[w.roleTitle, w.workplaceLabel].filter(Boolean).join(" · ")} · {incoming ? t("{name} asked you to take it", { name: w.fromName }) : t("You asked {name}", { name: w.toName ?? t("a teammate") })}
              </Text>
              {w.note ? <Text variant="footnote">“{w.note}”</Text> : null}
              {incoming && w.status === "requested" ? (
                <HStack gap={space.sm}>
                  <View style={{ flex: 1 }}>
                    <Button label={t("Take it")} icon={Check} disabled={act.isPending} onPress={() => act.mutate({ id: w.swapId, path: "respond", body: { response: "accept" } })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button label={t("Can't")} variant="destructive" icon={X} disabled={act.isPending} onPress={() => act.mutate({ id: w.swapId, path: "respond", body: { response: "decline" } })} />
                  </View>
                </HStack>
              ) : null}
              {!incoming && (w.status === "requested" || w.status === "accepted") ? (
                <Button label={t("Withdraw request")} variant="plain" size="small" disabled={act.isPending} onPress={() => act.mutate({ id: w.swapId, path: "withdraw" })} />
              ) : null}
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}
