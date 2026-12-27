import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { TeamsShift } from "@/api/teams";
import { Text } from "@/components/ui";
import { elevation, radius, space, useTheme } from "@/theme";

const NAME_W = 112;
const DAY_W = 84;
const ROW_H = 58;

/** Short time: 9am, 5:30pm. */
function short(iso: string, tz: string) {
  const s = new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz }).replace(/\s/g, "").replace(":00", "");
  return s.toLowerCase();
}

type Cell = { shiftId: string; startsAt: string; endsAt: string; paidMinutes: number; draft: boolean; status: string };

/**
 * The week as a calendar: people down the side, days across, each person's hours in
 * the cell. Drafts are outlined, published shifts filled; open places get their own row.
 * Tap a cell to open the shift.
 */
export function RosterCalendar({ days, timezone }: { days: { date: string; shifts: TeamsShift[] }[]; timezone: string }) {
  const { colors } = useTheme();
  const dates = days.map((d) => d.date);
  const people = new Map<string, { name: string; cells: Map<string, Cell[]>; minutes: number }>();
  const open = new Map<string, { count: number; shiftId: string }>();
  for (const day of days) {
    for (const s of day.shifts) {
      if (s.status === "cancelled") continue;
      if (s.open) {
        const o = open.get(day.date) ?? { count: 0, shiftId: s.shiftId };
        o.count += s.open;
        open.set(day.date, o);
      }
      for (const p of s.people) {
        const row = people.get(p.employeeId) ?? { name: p.name, cells: new Map(), minutes: 0 };
        const list = row.cells.get(day.date) ?? [];
        list.push({ shiftId: s.shiftId, startsAt: p.startsAt, endsAt: p.endsAt, paidMinutes: p.paidMinutes, draft: s.status === "draft", status: p.status });
        row.cells.set(day.date, list);
        row.minutes += p.paidMinutes;
        people.set(p.employeeId, row);
      }
    }
  }
  const rows = [...people.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name));
  const dayHead = (date: string) => {
    const d = new Date(`${date}T12:00:00Z`);
    return { dow: d.toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" }), num: d.getUTCDate() };
  };
  const hrs = (m: number) => `${Math.round((m / 60) * 10) / 10}h`;

  if (!rows.length && !open.size) {
    return (
      <View style={[styles.wrap, { backgroundColor: colors.surface }, elevation(colors)]}>
        <Text color="muted" style={{ padding: space.lg }}>
          No shifts on this week yet.
        </Text>
      </View>
    );
  }

  const cellsFor = (cells: Cell[], name: string, date: string) =>
    cells.map((c, i) => (
      <Pressable
        key={`${c.shiftId}-${i}`}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${date}, ${short(c.startsAt, timezone)} to ${short(c.endsAt, timezone)}${c.draft ? ", draft" : ""}`}
        onPress={() => router.push(`/teams/schedule/${c.shiftId}`)}
        style={({ pressed }) => [
          styles.chip,
          c.draft ? { borderColor: colors.primary, borderStyle: "dashed", borderWidth: 1.5, backgroundColor: colors.surface } : { backgroundColor: colors.primary },
          pressed && { opacity: 0.7 },
        ]}
      >
        <Text variant="caption" weight="700" style={{ color: c.draft ? colors.primary : colors.primaryForeground }} numberOfLines={1}>
          {short(c.startsAt, timezone)}–{short(c.endsAt, timezone)}
        </Text>
      </Pressable>
    ));
  const line = { borderBottomColor: colors.border };

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surface }, elevation(colors)]} accessibilityLabel="Roster calendar">
      <View style={{ flexDirection: "row" }}>
        {/* Names stay put while the days scroll sideways. */}
        <View style={[styles.nameCol, { borderRightColor: colors.border }]}>
          <View style={[styles.cellRow, styles.head, line]}>
            <Text variant="caption" color="muted" weight="700" style={{ paddingHorizontal: space.md }}>
              {rows.length} {rows.length === 1 ? "person" : "people"}
            </Text>
          </View>
          {rows.map(([id, row]) => (
            <View key={id} style={[styles.cellRow, styles.name, line]}>
              <Text variant="subhead" weight="700" numberOfLines={1}>
                {row.name}
              </Text>
              <Text variant="caption" color="muted">
                {hrs(row.minutes)}
              </Text>
            </View>
          ))}
          {open.size ? (
            <View style={[styles.cellRow, styles.name]}>
              <Text variant="subhead" weight="700" color="warningFg">
                Open
              </Text>
            </View>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View>
            <View style={[styles.cellRow, line, { flexDirection: "row" }]}>
              {dates.map((date) => {
                const h = dayHead(date);
                return (
                  <View key={date} style={[styles.day, styles.head]}>
                    <Text variant="caption" color="muted" weight="700">
                      {h.dow.toUpperCase()}
                    </Text>
                    <Text variant="headline" weight="800">
                      {h.num}
                    </Text>
                  </View>
                );
              })}
            </View>
            {rows.map(([id, row]) => (
              <View key={id} style={[styles.cellRow, line, { flexDirection: "row" }]}>
                {dates.map((date) => (
                  <View key={date} style={styles.day}>
                    {cellsFor(row.cells.get(date) ?? [], row.name, date)}
                  </View>
                ))}
              </View>
            ))}
            {open.size ? (
              <View style={[styles.cellRow, { flexDirection: "row" }]}>
                {dates.map((date) => {
                  const o = open.get(date);
                  return (
                    <View key={date} style={styles.day}>
                      {o ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${o.count} open on ${date}`}
                          onPress={() => router.push(`/teams/schedule/${o.shiftId}`)}
                          style={[styles.chip, { backgroundColor: colors.warningBg }]}
                        >
                          <Text variant="caption" weight="700" color="warningFg">
                            {o.count} open
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        </ScrollView>
      </View>
      <View style={[styles.legend, { borderTopColor: colors.border }]}>
        <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
        <Text variant="caption" color="muted">
          Published
        </Text>
        <View style={[styles.swatch, { borderColor: colors.primary, borderWidth: 1.5, borderStyle: "dashed" }]} />
        <Text variant="caption" color="muted">
          Draft (not sent yet)
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius.lg, overflow: "hidden" },
  cellRow: { height: ROW_H, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "transparent" },
  nameCol: { width: NAME_W, borderRightWidth: StyleSheet.hairlineWidth },
  head: { justifyContent: "center", alignItems: "center" },
  name: { paddingHorizontal: space.md, justifyContent: "center" },
  day: { width: DAY_W, height: ROW_H, paddingHorizontal: 3, gap: 3, justifyContent: "center", alignItems: "stretch" },
  chip: { borderRadius: 10, paddingHorizontal: 6, paddingVertical: 5, alignItems: "center" },
  legend: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  swatch: { width: 14, height: 10, borderRadius: 3 },
});
