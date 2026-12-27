import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import type { TeamsShift } from "@/api/teams";
import { Avatar, Text } from "@/components/ui";
import { elevation, radius, space, useTheme } from "@/theme";

type Day = { date: string; shifts: TeamsShift[] };

const live = (s: TeamsShift) => s.status !== "cancelled";
const short = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz }).replace(/\s/g, "").replace(":00", "").toLowerCase();
/** Minutes after local midnight of `date` (can run past 1440 for overnight shifts). */
function minutesInto(iso: string, date: string, tz: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "0";
  const localDate = `${get("year")}-${get("month")}-${get("day")}`;
  const mins = Number(get("hour")) * 60 + Number(get("minute"));
  return localDate === date ? mins : localDate > date ? mins + 1440 : mins - 1440;
}

/**
 * One day as a timeline: each person's bar from start to finish across the
 * day's hours, drafts outlined. Tap a bar to open the shift.
 */
export function DayRoster({ day, timezone }: { day: Day | undefined; timezone: string }) {
  const { colors } = useTheme();
  const shifts = (day?.shifts ?? []).filter(live);
  const rows = shifts.flatMap((s) => s.people.map((p) => ({ s, p, from: minutesInto(p.startsAt, day!.date, timezone), to: minutesInto(p.endsAt, day!.date, timezone) })));
  const open = shifts.filter((s) => s.open > 0);
  if (!rows.length && !open.length) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface }, elevation(colors)]}>
        <Text color="muted" style={{ padding: space.lg }}>
          Nobody is rostered this day.
        </Text>
      </View>
    );
  }
  const starts = [...rows.map((r) => r.from), ...open.map((s) => minutesInto(s.startsAt, day!.date, timezone))];
  const ends = [...rows.map((r) => r.to), ...open.map((s) => minutesInto(s.endsAt, day!.date, timezone))];
  const lo = Math.floor(Math.min(...starts) / 60) * 60;
  const hi = Math.ceil(Math.max(...ends) / 60) * 60;
  const span = Math.max(60, hi - lo);
  const ticks: number[] = [];
  const step = span > 12 * 60 ? 180 : span > 6 * 60 ? 120 : 60;
  for (let m = lo; m <= hi; m += step) ticks.push(m);
  const label = (m: number) => {
    const h = Math.floor((((m % 1440) + 1440) % 1440) / 60);
    return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
  };
  const pct = (m: number) => `${((m - lo) / span) * 100}%` as const;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, elevation(colors)]}>
      <View style={styles.axisRow}>
        <View style={styles.who} />
        <View style={[styles.track, { height: 30 }]}>
          {ticks.map((t) => (
            <Text key={t} variant="caption" color="muted" style={[styles.tick, { left: pct(t) }]}>
              {label(t)}
            </Text>
          ))}
        </View>
      </View>
      {rows
        .sort((a, b) => a.from - b.from || a.p.name.localeCompare(b.p.name))
        .map(({ s, p, from, to }) => {
          const draft = s.status === "draft";
          return (
            <Pressable
              key={p.assignmentId}
              accessibilityRole="button"
              accessibilityLabel={`${p.name}, ${short(p.startsAt, timezone)} to ${short(p.endsAt, timezone)}, ${s.roleTitle}${draft ? ", draft" : ""}`}
              onPress={() => router.push(`/teams/schedule/${s.shiftId}`)}
              style={({ pressed }) => [styles.row, { borderTopColor: colors.border }, pressed && { opacity: 0.7 }]}
            >
              <View style={[styles.who, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
                <Avatar name={p.name} size={24} />
                <Text variant="footnote" weight="700" numberOfLines={1} style={{ flex: 1 }}>
                  {p.name}
                </Text>
              </View>
              <View style={styles.track}>
                {ticks.map((t) => (
                  <View key={t} style={[styles.grid, { left: pct(t), backgroundColor: colors.border }]} />
                ))}
                <View
                  style={[
                    styles.bar,
                    { left: pct(from), width: `${((to - from) / span) * 100}%` },
                    draft ? { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.primary, backgroundColor: colors.primarySoft } : { backgroundColor: colors.primary },
                  ]}
                >
                  <Text variant="caption" weight="700" numberOfLines={1} style={{ color: draft ? colors.primary : colors.primaryForeground }}>
                    {short(p.startsAt, timezone)}–{short(p.endsAt, timezone)}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      {open.map((s) => {
        const from = minutesInto(s.startsAt, day!.date, timezone);
        const to = minutesInto(s.endsAt, day!.date, timezone);
        return (
          <Pressable key={`open-${s.shiftId}`} accessibilityRole="button" onPress={() => router.push(`/teams/schedule/${s.shiftId}`)} style={[styles.row, { borderTopColor: colors.border }]}>
            <View style={styles.who}>
              <Text variant="footnote" weight="700" color="warningFg">
                {s.open} open
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.bar, { left: pct(from), width: `${((to - from) / span) * 100}%`, backgroundColor: colors.warningBg }]}>
                <Text variant="caption" weight="700" color="warningFg" numberOfLines={1}>
                  {short(s.startsAt, timezone)}–{short(s.endsAt, timezone)}
                </Text>
              </View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A month: one square per date with how many people work, their initials and
 * a dot for drafts. Tap a date to see that day.
 */
export function MonthRoster({ month, days, onPickDay }: { month: string; days: Day[]; onPickDay: (date: string) => void }) {
  const { colors } = useTheme();
  const byDate = new Map(days.map((d) => [d.date, d]));
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);
  const today = new Date().toLocaleDateString("en-CA");
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, elevation(colors)]}>
      <View style={styles.weekHead}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
          <Text key={i} variant="caption" color="muted" weight="700" style={styles.weekHeadCell}>
            {d}
          </Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={[styles.monthRow, { borderTopColor: colors.border }]}>
          {cells.slice(r * 7, r * 7 + 7).map((date, i) => {
            if (!date) return <View key={i} style={styles.monthCell} />;
            const day = byDate.get(date);
            const shifts = (day?.shifts ?? []).filter(live);
            const people = [...new Map(shifts.flatMap((s) => s.people).map((p) => [p.employeeId, p.name])).values()];
            const drafts = shifts.some((s) => s.status === "draft");
            const open = shifts.reduce((t, s) => t + s.open, 0);
            const isToday = date === today;
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={`${date}: ${people.length} people${open ? `, ${open} open` : ""}${drafts ? ", has drafts" : ""}`}
                onPress={() => onPickDay(date)}
                style={({ pressed }) => [styles.monthCell, pressed && { backgroundColor: colors.surfaceSubtle }]}
              >
                <View style={[styles.dateBadge, isToday && { backgroundColor: colors.primary }]}>
                  <Text variant="footnote" weight="800" style={{ color: isToday ? colors.primaryForeground : colors.foreground }}>
                    {Number(date.slice(8))}
                  </Text>
                </View>
                {people.length ? (
                  <Text variant="caption" weight="700" color="primary" maxFontSizeMultiplier={1.2}>
                    {people.length} on
                  </Text>
                ) : null}
                <View style={{ flexDirection: "row", gap: 3, marginTop: 2 }}>
                  {drafts ? <View style={[styles.dot, { borderColor: colors.primary, borderWidth: 1.5 }]} /> : null}
                  {open ? <View style={[styles.dot, { backgroundColor: colors.warningFg }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={[styles.legend, { borderTopColor: colors.border }]}>
        <View style={[styles.dot, { borderColor: colors.primary, borderWidth: 1.5 }]} />
        <Text variant="caption" color="muted">
          Drafts
        </Text>
        <View style={[styles.dot, { backgroundColor: colors.warningFg }]} />
        <Text variant="caption" color="muted">
          Open spots
        </Text>
        <Text variant="caption" color="muted" style={{ marginLeft: "auto" }}>
          Tap a day to see it
        </Text>
      </View>
    </View>
  );
}

const WHO = 124;
const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: "hidden" },
  axisRow: { flexDirection: "row", height: 34, alignItems: "flex-end" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  who: { width: WHO, paddingLeft: space.md, paddingRight: space.sm },
  track: { flex: 1, height: 48, marginRight: space.md, justifyContent: "center" },
  tick: { position: "absolute", top: 8, transform: [{ translateX: -12 }], fontSize: 10, lineHeight: 14 },
  grid: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  bar: { position: "absolute", height: 30, borderRadius: 9, justifyContent: "center", paddingHorizontal: 6, minWidth: 28, overflow: "hidden" },
  weekHead: { flexDirection: "row", paddingVertical: space.sm },
  weekHeadCell: { flex: 1, textAlign: "center" },
  monthRow: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  monthCell: { flex: 1, minHeight: 64, alignItems: "center", paddingVertical: 6, gap: 2 },
  dateBadge: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legend: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
