import { router } from "expo-router";
import { ArrowLeftRight, CalendarPlus, ChevronLeft, ChevronRight, Hand } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { dateLabel, hoursLabel, mondayOf, useMyShifts, usePickupShifts } from "@/api/roster";
import { useMySwaps } from "@/api/swaps";
import { useMyWeek } from "@/api/staff";
import { useMyWork } from "@/api/teams";
import { ShiftList } from "@/components/work/shift-lists";
import { MyMonth, MyWeek } from "@/components/work/my-calendar";
import { ErrorState, Hero, HeroButton, HeroStat, HStack, Screen, SegmentedControl, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { addShiftsToCalendar } from "@/lib/calendar-subscribe";
import { locale, t } from "@/lib/i18n";
import { space } from "@/theme";

type View = "week" | "month" | "list";

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const localDay = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: tz });

/** Your shifts as a week or month calendar (the same look as the manager's roster), or as a list to accept. */
export default function WorkSchedule() {
  const toast = useToast();
  const shifts = useMyShifts();
  const pickup = usePickupShifts();
  const swaps = useMySwaps();
  const week = useMyWeek();
  const work = useMyWork();
  const thisMonday = mondayOf(new Date());
  const [view, setView] = useState<View>("week");
  const [monday, setMonday] = useState(thisMonday);
  const [month, setMonth] = useState(() => new Date().toLocaleDateString("en-CA").slice(0, 7));
  const all = useMemo(() => shifts.data?.shifts ?? [], [shifts.data]);
  const waiting = all.filter((s) => s.status === "proposed").length;
  const openCount = pickup.data?.shifts.length ?? 0;
  const swapCount = swaps.data?.swaps.filter((w) => w.direction === "incoming" && w.status === "requested").length ?? 0;

  const inWeek = all.filter((s) => {
    const d = localDay(s.startsAt, s.timezone);
    return d >= monday && d <= addDays(monday, 6);
  });
  const weekPaid = inWeek.filter((s) => s.status !== "proposed").reduce((t, s) => t + s.paidMinutes, 0);
  const pay = work.data?.employments.map((e) => e.pay?.find((p) => p.weekStart === monday)).find(Boolean);
  const contract = monday === thisMonday ? week.data?.jobs.find((j) => j.minWeeklyHours) : undefined;

  const shiftMonth = (n: number) => {
    const d = new Date(`${month}-01T12:00:00`);
    d.setMonth(d.getMonth() + n);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const canBack = view === "month" ? month > thisMonday.slice(0, 7) : monday > thisMonday;
  const step = (n: number) => (view === "month" ? shiftMonth(n) : setMonday((m) => addDays(m, 7 * n)));
  const title =
    view === "month"
      ? new Date(`${month}-01T12:00:00`).toLocaleDateString(locale(), { month: "long", year: "numeric" })
      : view === "list"
        ? t("All upcoming shifts")
        : monday === thisMonday
          ? t("This week")
          : `${t("Week of")} ${dateLabel(monday)}`;

  return (
    <Screen onRefresh={() => Promise.all([shifts.refetch(), pickup.refetch(), swaps.refetch(), week.refetch(), work.refetch()])}>
      <VStack gap={space.lg}>
        <Hero>
          <HStack gap={space.sm} style={{ justifyContent: "space-between" }}>
            {view !== "list" ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("Previous")} disabled={!canBack} onPress={() => step(-1)} hitSlop={12} style={[styles.navBtn, !canBack && { opacity: 0.35 }]}>
                <ChevronLeft color="#FFFFFF" size={20} />
              </Pressable>
            ) : null}
            <VStack gap={2} style={{ flex: 1, alignItems: "center" }}>
              <Text variant="caption" weight="700" color="heroMuted">
                {t("MY SHIFTS")}
              </Text>
              <Text variant="title3" weight="800" style={{ color: "#FFFFFF" }} numberOfLines={1} adjustsFontSizeToFit>
                {title}
              </Text>
            </VStack>
            {view !== "list" ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t("Next")} onPress={() => step(1)} hitSlop={12} style={styles.navBtn}>
                <ChevronRight color="#FFFFFF" size={20} />
              </Pressable>
            ) : null}
          </HStack>
          {view === "week" ? (
            <HStack gap={space.sm} style={{ marginTop: space.lg }}>
              <HeroStat value={String(inWeek.length)} label={t("shifts")} />
              <HeroStat
                value={contract ? `${hoursLabel(weekPaid)} / ${contract.minWeeklyHours}h` : hoursLabel(weekPaid)}
                label={contract ? t("of minimum") : t("paid hours")}
              />
              <HeroStat value={pay && pay.grossCents > 0 ? `~$${Math.round(pay.grossCents / 100).toLocaleString(locale())}` : "—"} label={t("before tax")} />
            </HStack>
          ) : null}
          <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
            <HeroButton
              label={openCount ? t("Pick up ({n})", { n: openCount }) : t("Pick up")}
              solid={openCount > 0}
              icon={<Hand size={15} color={openCount ? "#04332B" : "#FFFFFF"} />}
              onPress={() => router.push("/work/schedule/pickup")}
            />
            <HeroButton label={swapCount ? t("Swaps ({n})", { n: swapCount }) : t("Swaps")} icon={<ArrowLeftRight size={15} color="#FFFFFF" />} onPress={() => router.push("/work/schedule/swaps")} />
            <HeroButton label={t("Add to calendar")} icon={<CalendarPlus size={15} color="#FFFFFF" />} onPress={() => void addShiftsToCalendar((m) => toast.error(m))} />
          </HStack>
        </Hero>

        {waiting ? (
          <Pressable accessibilityRole="button" onPress={() => setView("list")}>
            <Text variant="subhead" weight="700" color="warningFg" style={{ paddingHorizontal: space.xs }}>
              {waiting === 1 ? t("1 shift is waiting for your answer. Tap to accept or decline.") : t("{n} shifts are waiting for your answer. Tap to accept or decline.", { n: waiting })}
            </Text>
          </Pressable>
        ) : null}

        <SegmentedControl<View>
          accessibilityLabel={t("Schedule view")}
          value={view}
          onChange={setView}
          segments={[
            { value: "week", label: t("Week") },
            { value: "month", label: t("Month") },
            { value: "list", label: t("List"), count: waiting || undefined },
          ]}
        />

        {shifts.isPending ? <SkeletonList rows={3} /> : null}
        {shifts.isError ? <ErrorState error={shifts.error} onRetry={() => shifts.refetch()} /> : null}
        {shifts.data && view === "week" ? <MyWeek monday={monday} shifts={inWeek} /> : null}
        {shifts.data && view === "month" ? (
          <MyMonth
            month={month}
            shifts={all}
            onPickDay={(date) => {
              setMonday(mondayOf(new Date(`${date}T12:00:00`)) < thisMonday ? thisMonday : mondayOf(new Date(`${date}T12:00:00`)));
              setView("week");
            }}
          />
        ) : null}
        {view === "list" ? <ShiftList query={shifts} /> : null}
      </VStack>
    </Screen>
  );
}

const styles = StyleSheet.create({
  navBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
});
