import { Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { radius, useTheme } from "@/theme";
import { Text } from "./text";

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Optional count shown after the label. */
  count?: number;
}

export function SegmentedControl<T extends string>({ segments, value, onChange, accessibilityLabel }: { segments: Segment<T>[]; value: T; onChange: (v: T) => void; accessibilityLabel: string }) {
  const { colors, scheme } = useTheme();
  return (
    <View style={[styles.track, { backgroundColor: scheme === "dark" ? colors.surface : colors.neutralBg }]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {segments.map((s) => {
        const selected = s.value === value;
        const label = s.count !== undefined ? `${s.label} (${s.count})` : s.label;
        return (
          <Pressable
            key={s.value}
            onPress={() => {
              if (selected) return;
              haptic.tap();
              onChange(s.value);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
            style={[styles.segment, selected && [styles.selected, { backgroundColor: scheme === "dark" ? colors.borderStrong : colors.surface }]]}
          >
            <Text variant="footnote" weight={selected ? "600" : "500"} numberOfLines={1} maxFontSizeMultiplier={1.4}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", borderRadius: radius.sm + 1, padding: 2 },
  segment: { flex: 1, minHeight: 34, alignItems: "center", justifyContent: "center", borderRadius: radius.sm - 1, paddingHorizontal: 6 },
  selected: { shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
});
