import { Check } from "lucide-react-native";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      accessibilityRole="togglebutton"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.primarySoft : pressed ? colors.surfaceSubtle : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
        },
      ]}
    >
      {selected ? <Check size={14} color={colors.primary} strokeWidth={2.6} /> : null}
      <Text variant="footnote" weight="600" style={{ color: selected ? colors.primary : colors.foreground }} maxFontSizeMultiplier={1.5}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Horizontally scrolling row of filter chips. */
export function ChipBar({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bar}>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 34, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1 },
  bar: { gap: space.sm, paddingVertical: 2 },
});
