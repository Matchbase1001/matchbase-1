import type { DayAvailability, TimeBlock, Weekday } from "@domain/types";
import { DAY_LABELS, formatMinutes } from "@domain/time";
import { Plus, Trash } from "lucide-react-native";
import { Pressable, StyleSheet, Switch, View } from "react-native";
import { Chip, Stepper, Text } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

const MAX_BLOCKS = 6;

function nextBlock(blocks: TimeBlock[]): TimeBlock {
  const lastEnd = blocks.reduce((m, b) => Math.max(m, b.end ?? b.start + 60), 0);
  const start = blocks.length ? Math.min(lastEnd + 60, 22 * 60) : 9 * 60;
  return { start, end: Math.min(start + 4 * 60, 1440) };
}

export function DayEditor({ day, value, onChange }: { day: Weekday; value: DayAvailability; onChange: (v: DayAvailability) => void }) {
  const { colors } = useTheme();
  const label = DAY_LABELS[day].long;
  const available = value.status === "available";
  const statusText = available ? `${value.blocks.length || "No"} time block${value.blocks.length === 1 ? "" : "s"}` : value.status === "unavailable" ? "Not available" : "Not stated";

  const setBlock = (i: number, b: TimeBlock) => onChange({ ...value, blocks: value.blocks.map((x, j) => (j === i ? b : x)) });

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text variant="headline">{label}</Text>
          <Text variant="footnote" color="muted">
            {statusText}
          </Text>
        </View>
        <Switch
          value={available}
          onValueChange={(on) => {
            haptic.tap();
            onChange(on ? { status: "available", blocks: value.blocks.length ? value.blocks : [nextBlock([])] } : { status: "unavailable", blocks: [] });
          }}
          trackColor={{ true: colors.primary, false: colors.borderStrong }}
          accessibilityLabel={`Available on ${label}`}
        />
      </View>
      {available ? (
        <View style={{ gap: space.md }}>
          {value.blocks.map((b, i) => (
            <View key={i} style={[styles.block, { backgroundColor: colors.surfaceSubtle, borderColor: colors.border }]}>
              <View style={styles.blockHeader}>
                <Text variant="footnote" color="muted" weight="600">
                  {b.end === null ? `From ${formatMinutes(b.start)}, finish not set` : `${formatMinutes(b.start)} – ${formatMinutes(b.end)}`}
                </Text>
                <Pressable
                  onPress={() => {
                    haptic.tap();
                    const blocks = value.blocks.filter((_, j) => j !== i);
                    onChange(blocks.length ? { ...value, blocks } : { status: "unavailable", blocks: [] });
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${label} time block ${i + 1}`}
                >
                  <Trash size={18} color={colors.dangerFg} />
                </Pressable>
              </View>
              <Stepper
                label={`${label} block ${i + 1} start`}
                value={b.start}
                min={0}
                max={1410}
                step={30}
                format={formatMinutes}
                onChange={(start) => setBlock(i, { start, end: b.end !== null && b.end <= start ? Math.min(start + 60, 1440) : b.end })}
              />
              {b.end !== null ? (
                <Stepper label={`${label} block ${i + 1} finish`} value={b.end} min={b.start + 30} max={1440} step={30} format={formatMinutes} onChange={(end) => setBlock(i, { ...b, end })} />
              ) : null}
              <Chip label="Finish time not sure" selected={b.end === null} onPress={() => setBlock(i, { ...b, end: b.end === null ? Math.min(b.start + 4 * 60, 1440) : null })} />
            </View>
          ))}
          {value.blocks.length < MAX_BLOCKS ? (
            <Pressable
              onPress={() => {
                haptic.tap();
                onChange({ ...value, blocks: [...value.blocks, nextBlock(value.blocks)] });
              }}
              accessibilityRole="button"
              accessibilityLabel={`Add a time block on ${label}`}
              style={styles.add}
            >
              <Plus size={18} color={colors.primary} />
              <Text variant="subhead" color="primary" weight="600">
                Add time block
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
  header: { flexDirection: "row", alignItems: "center", gap: space.md },
  block: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, padding: space.md, gap: space.sm },
  blockHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  add: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingVertical: space.xs, alignSelf: "flex-start", minHeight: 36 },
});
