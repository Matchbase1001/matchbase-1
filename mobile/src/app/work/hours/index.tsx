import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { ClockAlert, Timer, Wrench } from "lucide-react-native";
import { dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { dayIn, timeIn, useMyWork, type WeekHours } from "@/api/teams";
import { useFixRequests, useMyWeek } from "@/api/staff";
import { Badge, Banner, Card, ErrorState, Hero, HeroButton, HeroStat, HStack, Screen, Section, SegmentedControl, SkeletonList, Text, VStack } from "@/components/ui";
import { space, useTheme } from "@/theme";
import { locale, t } from "@/lib/i18n";

type WeekPick = "last" | "this" | "next";
const PICK_INDEX: Record<WeekPick, number> = { last: 0, this: 1, next: 2 };
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Rostered against worked hours for one week, with a bar per day. */
function WeekCompare({ week, isThisWeek }: { week: WeekHours; isThisWeek: boolean }) {
  const { colors } = useTheme();
  const max = Math.max(60, ...week.days.map((d) => Math.max(d.plannedMinutes, d.workedMinutes)));
  const left = Math.max(0, week.plannedMinutes - week.workedMinutes);
  return (
    <Card>
      <VStack gap={space.md}>
        <HStack gap={space.lg}>
          <VStack gap={2} style={{ flex: 1 }}>
            <Text color="muted" variant="footnote">{t("Rostered")}</Text>
            <Text variant="title2">{hoursLabel(week.plannedMinutes)}</Text>
          </VStack>
          <VStack gap={2} style={{ flex: 1 }}>
            <Text color="muted" variant="footnote">{t("Worked")}</Text>
            <Text variant="title2">{hoursLabel(week.workedMinutes)}</Text>
          </VStack>
        </HStack>
        {isThisWeek && left ? (
          <Text color="muted" variant="footnote">
            {hoursLabel(left)} still to work this week.
          </Text>
        ) : null}
        {week.waitingMinutes ? (
          <Text color="muted" variant="footnote">
            Plus {hoursLabel(week.waitingMinutes)} offered and waiting for your answer (Schedule tab).
          </Text>
        ) : null}
        <VStack gap={space.sm}>
          {week.days.map((d, i) => (
            <View
              key={d.date}
              accessible
              accessibilityLabel={`${DAY[i]}: rostered ${hoursLabel(d.plannedMinutes)}, worked ${hoursLabel(d.workedMinutes)}`}
              style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}
            >
              <Text variant="footnote" style={{ width: 34 }}>
                {t(DAY[i])}
              </Text>
              <VStack gap={3} style={{ flex: 1 }}>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${(d.plannedMinutes / max) * 100}%`, backgroundColor: colors.primary, opacity: 0.45 }} />
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${(d.workedMinutes / max) * 100}%`, backgroundColor: colors.positiveFg }} />
                </View>
              </VStack>
              <Text variant="footnote" color="muted" style={{ width: 96, textAlign: "right" }}>
                {d.plannedMinutes || d.workedMinutes ? `${hoursLabel(d.plannedMinutes)} / ${hoursLabel(d.workedMinutes)}` : "–"}
              </Text>
            </View>
          ))}
        </VStack>
        <HStack gap={space.md}>
          <HStack gap={4} style={{ alignItems: "center" }}>
            <View style={{ width: 10, height: 6, borderRadius: 3, backgroundColor: colors.primary, opacity: 0.45 }} />
            <Text variant="footnote" color="muted">{t("Rostered")}</Text>
          </HStack>
          <HStack gap={4} style={{ alignItems: "center" }}>
            <View style={{ width: 10, height: 6, borderRadius: 3, backgroundColor: colors.positiveFg }} />
            <Text variant="footnote" color="muted">{t("Worked (sent or approved)")}</Text>
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}

const STATUS: Record<string, { label: string; tone: "warning" | "positive" | "danger" | "neutral" }> = {
  draft: { label: "Not sent yet", tone: "neutral" },
  submitted: { label: "Waiting for approval", tone: "warning" },
  approved: { label: "Approved", tone: "positive" },
  returned: { label: "Sent back", tone: "danger" },
};

/** Their timesheets by week, with paid hours and approval status. */
export default function WorkHours() {
  const work = useMyWork();
  const myWeek = useMyWeek();
  const fixes = useFixRequests();
  const { colors } = useTheme();
  const [pick, setPick] = useState<WeekPick>("this");
  const jobs = work.data?.employments ?? [];
  const thisWeek = jobs.map((e) => e.hours?.[1]).filter(Boolean) as WeekHours[];
  const worked = thisWeek.reduce((t, w) => t + w.workedMinutes, 0);
  const rostered = thisWeek.reduce((t, w) => t + w.plannedMinutes, 0);
  const gross = jobs.reduce((t, e) => t + (e.pay?.find((p) => p.weekStart === e.thisWeek)?.grossCents ?? 0), 0);
  const contract = myWeek.data?.jobs.find((j) => j.minWeeklyHours);
  const pendingFix = new Map((fixes.data?.requests ?? []).filter((r) => r.status === "pending" && r.timesheetId).map((r) => [r.timesheetId!, r]));
  const fixOpen = (fixes.data?.requests ?? []).filter((r) => r.status === "pending").length;
  return (
    <Screen onRefresh={() => Promise.all([work.refetch(), myWeek.refetch(), fixes.refetch()])}>
      <VStack gap={space.lg}>
        {jobs.length ? (
          <Hero>
            <Text variant="caption" weight="700" color="heroMuted">
              {t("THIS WEEK")}
            </Text>
            <HStack gap={space.sm} style={{ marginTop: space.sm }}>
              <HeroStat value={hoursLabel(worked)} label={t("worked")} />
              <HeroStat value={hoursLabel(rostered)} label={t("rostered")} />
              <HeroStat value={gross > 0 ? `~$${Math.round(gross / 100).toLocaleString(locale())}` : "—"} label={t("before tax")} />
            </HStack>
            {contract?.minWeeklyHours ? (
              <VStack gap={6} style={{ marginTop: space.md }}>
                <HStack style={{ justifyContent: "space-between" }}>
                  <Text variant="footnote" weight="700" style={{ color: "#FFFFFF" }}>
                    {t("{r} of your {min}h minimum rostered", { r: hoursLabel(contract.rosteredMinutes), min: contract.minWeeklyHours })}
                  </Text>
                </HStack>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.16)" }}>
                  <View style={{ height: 8, borderRadius: 4, width: `${Math.min(100, (contract.rosteredMinutes / (contract.minWeeklyHours * 60)) * 100)}%`, backgroundColor: colors.mint }} />
                </View>
                {contract.rosteredMinutes < contract.minWeeklyHours * 60 ? (
                  <Text variant="footnote" color="heroMuted">
                    {t("{h} short of your contract. Pick up a shift or talk to your manager.", { h: hoursLabel(contract.minWeeklyHours * 60 - contract.rosteredMinutes) })}
                  </Text>
                ) : null}
              </VStack>
            ) : null}
            <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
              <HeroButton label={t("Missed a clock-in?")} icon={<ClockAlert size={15} color="#FFFFFF" />} onPress={() => router.push("/work/hours/fix")} />
              {fixOpen ? <HeroButton label={fixOpen === 1 ? t("1 fix waiting") : t("{n} fixes waiting", { n: fixOpen })} onPress={() => router.navigate("/work/requests?tab=fix")} /> : null}
            </HStack>
          </Hero>
        ) : null}
        {work.isPending ? <SkeletonList rows={4} /> : null}
        {work.isError ? <ErrorState error={work.error} onRetry={() => work.refetch()} /> : null}
        {work.data?.employments.some((e) => e.hours?.length) ? (
          <SegmentedControl<WeekPick>
            accessibilityLabel="Which week"
            value={pick}
            onChange={setPick}
            segments={[
              { value: "last", label: t("Last week") },
              { value: "this", label: t("This week") },
              { value: "next", label: t("Next week") },
            ]}
          />
        ) : null}
        {work.data?.employments.map((e) => {
          const week = e.hours?.[PICK_INDEX[pick]];
          const pay = e.pay?.find((p) => p.weekStart === week?.weekStart);
          return week ? (
            <Section
              key={`${e.employmentId}-compare`}
              title={`${e.orgName} · week of ${dateLabel(week.weekStart)}`}
              footer={
                pay && pay.grossCents > 0
                  ? t("Estimated pay: about ${gross} before tax, plus ${superAmt} super, from your roster and award rates. Your payslip is the final amount.", { gross: Math.round(pay.grossCents / 100).toLocaleString(locale()), superAmt: Math.round(pay.superCents / 100).toLocaleString(locale()) })
                  : undefined
              }
            >
              <WeekCompare week={week} isThisWeek={pick === "this"} />
            </Section>
          ) : null;
        })}
        {work.data?.employments.map((e) => {
          const weeks = new Map<string, typeof e.timesheets>();
          for (const t of e.timesheets) {
            const k = mondayOf(new Date(t.startsAt));
            weeks.set(k, [...(weeks.get(k) ?? []), t]);
          }
          if (!e.timesheets.length) return <Banner key={e.employmentId} icon={Timer} title={t("No hours yet")} body={`Hours from your shifts at ${e.orgName} show here once you've worked them.`} />;
          return [...weeks.entries()].map(([monday, list]) => {
            const total = list.reduce((t, x) => t + x.paidMinutes, 0);
            return (
              <Section key={`${e.employmentId}-${monday}`} title={`${t("Week of")} ${dateLabel(monday)} · ${hoursLabel(total)}`}>
                {list.map((ts) => {
                  const st = STATUS[ts.status] ?? { label: ts.status, tone: "neutral" as const };
                  const fix = pendingFix.get(ts.timesheetId);
                  const fixable = Date.now() - new Date(ts.startsAt).getTime() < 28 * 86_400_000;
                  return (
                    <Card key={ts.timesheetId}>
                      <VStack gap={space.xs}>
                        <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                          <Text variant="headline">{dayIn(ts.startsAt, ts.timezone)}</Text>
                          <Badge label={t(st.label)} tone={st.tone} />
                        </HStack>
                        <Text color="muted" variant="footnote">
                          {timeIn(ts.startsAt, ts.timezone)} – {timeIn(ts.endsAt, ts.timezone)} · {hoursLabel(ts.paidMinutes)} paid
                        </Text>
                        {ts.returnReason && ts.status === "returned" ? (
                          <Text variant="footnote" color="dangerFg">
                            {t("Manager's note: {note}", { note: ts.returnReason })}
                          </Text>
                        ) : null}
                        {fix ? (
                          <Badge label={t("Fix sent · waiting for manager")} tone="warning" />
                        ) : fixable ? (
                          <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            onPress={() =>
                              router.push({ pathname: "/work/hours/fix", params: { timesheetId: ts.timesheetId, employmentId: e.employmentId, startsAt: ts.startsAt, endsAt: ts.endsAt, tz: ts.timezone } })
                            }
                            style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingVertical: 4 }}
                          >
                            <Wrench size={14} color={colors.primary} />
                            <Text variant="footnote" weight="700" color="primary">
                              {ts.status === "returned" ? t("Fix and resend") : t("Times wrong? Fix this")}
                            </Text>
                          </Pressable>
                        ) : null}
                      </VStack>
                    </Card>
                  );
                })}
              </Section>
            );
          });
        })}
      </VStack>
    </Screen>
  );
}
