import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import type { MyShift } from "@/api/roster";
import { Text } from "@/components/ui";
import { elevation, radius, space, useTheme } from "@/theme";
import { locale, t } from "@/lib/i18n";

/** Local date (YYYY-MM-DD) and minutes after midnight of an instant in a time zone. */
function local(iso: string, tz: string) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? "0";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, mins: Number(g("hour")) * 60 + Number(g("minute")) };
}
const short = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz }).replace(/\s/g, "").replace(":00", "").toLowerCase();
const open = (s: MyShift) => router.push(s.status === "proposed" ? "/work/schedule" : `/work/schedule/shift/${s.assignmentId}`);

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The week as a timeline, the same look as the manager's Day view:
 * one row per day, a bar from start to finish. Waiting-for-you shifts are outlined.
 */
export function MyWeek({ monday, shifts }: { monday: string; shifts: MyShift[] }) {
  const { colors } = useTheme();
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const rows = shifts
    .map((s) => {
      const a = local(s.startsAt, s.timezone);
      const b = local(s.endsAt, s.timezone);
      return { s, date: a.date, from: a.mins, to: b.date === a.date ? b.mins : b.mins + 1440 };
    })
    .filter((r) => days.includes(r.date));
  const lo = rows.length ? Math.floor(Math.min(...rows.map((r) => r.from)) / 60) * 60 : 9 * 60;
  const hi = rows.length ? Math.ceil(Math.max(...rows.map((r) => r.to)) / 60) * 60 : 17 * 60;
  const span = Math.max(240, hi - lo);
  const step = span > 12 * 60 ? 180 : span > 6 * 60 ? 120 : 60;
  const ticks: number[] = [];
  for (let m = lo; m <= lo + span; m += step) ticks.push(m);
  const pct = (m: number) => `${((m - lo) / span) * 100}%` as const;
  const label = (m: number) => {
    const h = Math.floor((m % 1440) / 60);
    return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
  };
  const today = new Date().toLocaleDateString("en-CA");
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, elevation(colors)]}>
      <View style={styles.axisRow}>
        <View style={styles.who} />
        <View style={[styles.track, { height: 30 }]}>
          {ticks.map((m) => (
            <Text key={m} variant="caption" color="muted" style={[styles.tick, { left: pct(m) }]}>
              {label(m)}
            </Text>
          ))}
        </View>
      </View>
      {days.map((date) => {
        const mine = rows.filter((r) => r.date === date);
        const d = new Date(`${date}T12:00:00Z`);
        const isToday = date === today;
        return (
          <View key={date} style={[styles.row, { borderTopColor: colors.border }]}>
            <View style={[styles.who, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
              <View style={[styles.dateBadge, isToday && { backgroundColor: colors.primary }]}>
                <Text variant="footnote" weight="800" style={{ color: isToday ? colors.primaryForeground : colors.foreground }}>
                  {d.getUTCDate()}
                </Text>
              </View>
              <Text variant="footnote" weight="700" color={mine.length ? "foreground" : "muted"}>
                {d.toLocaleDateString(locale(), { weekday: "short", timeZone: "UTC" })}
              </Text>
            </View>
            <View style={styles.track}>
              {ticks.map((m) => (
                <View key={m} style={[styles.grid, { left: pct(m), backgroundColor: colors.border }]} />
              ))}
              {mine.map(({ s, from, to }) => {
                const waiting = s.status === "proposed";
                return (
                  <Pressable
                    key={s.assignmentId}
                    accessibilityRole="button"
                    accessibilityLabel={`${short(s.startsAt, s.timezone)} to ${short(s.endsAt, s.timezone)}, ${s.roleTitle}, ${s.workplaceLabel}${waiting ? `, ${t("needs accepting")}` : ""}`}
                    onPress={() => open(s)}
                    style={[
                      styles.bar,
                      { left: pct(from), width: `${((to - from) / span) * 100}%` },
                      waiting ? { borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.warningFg, backgroundColor: colors.warningBg } : { backgroundColor: colors.primary },
                    ]}
                  >
                    <Text variant="caption" weight="700" numberOfLines={1} style={{ color: waiting ? colors.warningFg : colors.primaryForeground }}>
                      {short(s.startsAt, s.timezone)}–{short(s.endsAt, s.timezone)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
      <View style={[styles.legend, { borderTopColor: colors.border }]}>
        <View style={[styles.dot, { backgroundColor: colors.primary }]} />
        <Text variant="caption" color="muted">
          {t("Confirmed")}
        </Text>
        <View style={[styles.dot, { borderColor: colors.warningFg, borderWidth: 1.5 }]} />
        <Text variant="caption" color="muted">
          {t("Waiting for you")}
        </Text>
        <Text variant="caption" color="muted" style={{ marginLeft: "auto" }}>
          {t("Tap a shift for details")}
        </Text>
      </View>
    </View>
  );
}

/** A month: each date shows your start time, like the manager's Month view. Tap a date to see that week. */
export function MyMonth({ month, shifts, onPickDay }: { month: string; shifts: MyShift[]; onPickDay: (date: string) => void }) {
  const { colors } = useTheme();
  const byDate = new Map<string, MyShift[]>();
  for (const s of shifts) {
    const d = local(s.startsAt, s.timezone).date;
    byDate.set(d, [...(byDate.get(d) ?? []), s]);
  }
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
            const list = byDate.get(date) ?? [];
            const isToday = date === today;
            const waiting = list.some((s) => s.status === "proposed");
            return (
              <Pressable
                key={date}
                accessibilityRole="button"
                accessibilityLabel={`${date}: ${list.length ? list.map((s) => `${short(s.startsAt, s.timezone)} to ${short(s.endsAt, s.timezone)}`).join(", ") : t("no shift")}`}
                onPress={() => onPickDay(date)}
                style={({ pressed }) => [styles.monthCell, pressed && { backgroundColor: colors.surfaceSubtle }]}
              >
                <View style={[styles.dateBadge, isToday && { backgroundColor: colors.primary }]}>
                  <Text variant="footnote" weight="800" style={{ color: isToday ? colors.primaryForeground : colors.foreground }}>
                    {Number(date.slice(8))}
                  </Text>
                </View>
                {list.slice(0, 2).map((s) => (
                  <View key={s.assignmentId} style={[styles.pill, { backgroundColor: s.status === "proposed" ? colors.warningBg : colors.primarySoft }]}>
                    <Text variant="caption" weight="700" style={{ color: s.status === "proposed" ? colors.warningFg : colors.primary, fontSize: 10, lineHeight: 13 }} maxFontSizeMultiplier={1.2}>
                      {short(s.startsAt, s.timezone)}
                    </Text>
                  </View>
                ))}
                {waiting ? <View style={[styles.dot, { backgroundColor: colors.warningFg }]} /> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
      <View style={[styles.legend, { borderTopColor: colors.border }]}>
        <Text variant="caption" color="muted">
          {t("Shows your start time")}
        </Text>
        <Text variant="caption" color="muted" style={{ marginLeft: "auto" }}>
          {t("Tap a day to see its week")}
        </Text>
      </View>
    </View>
  );
}

const WHO = 76;
const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: "hidden" },
  axisRow: { flexDirection: "row", height: 34, alignItems: "flex-end" },
  row: { flexDirection: "row", alignItems: "center", minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  who: { width: WHO, paddingLeft: space.md, paddingRight: space.xs },
  track: { flex: 1, height: 48, marginRight: space.md, justifyContent: "center" },
  tick: { position: "absolute", top: 8, transform: [{ translateX: -12 }], fontSize: 10, lineHeight: 14 },
  grid: { position: "absolute", top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  bar: { position: "absolute", height: 30, borderRadius: 9, justifyContent: "center", paddingHorizontal: 6, minWidth: 28, overflow: "hidden" },
  weekHead: { flexDirection: "row", paddingVertical: space.sm },
  weekHeadCell: { flex: 1, textAlign: "center" },
  monthRow: { flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth },
  monthCell: { flex: 1, minHeight: 64, alignItems: "center", paddingVertical: 6, gap: 2 },
  dateBadge: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  pill: { borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legend: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
});
