import type { LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { elevation, radius, space, useTheme } from "@/theme";

export function Kpi({ label, value, hint, icon: Icon, tone = "primary", onPress }: { label: string; value: string; hint?: string; icon: LucideIcon; tone?: "primary" | "intelligence" | "warning"; onPress?: () => void }) {
  const { colors } = useTheme();
  const tint = tone === "intelligence" ? colors.intelligence : tone === "warning" ? colors.warningFg : colors.primary;
  const body = (pressed: boolean) => (
    <View style={[styles.card, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface }, elevation(colors)]}>
      <View style={[styles.icon, { backgroundColor: tone === "intelligence" ? colors.intelligenceSoft : tone === "warning" ? colors.warningBg : colors.primarySoft }]}>
        <Icon size={17} color={tint} strokeWidth={2.2} />
      </View>
      <Text variant="title2" weight="800" maxFontSizeMultiplier={1.4}>
        {value}
      </Text>
      <Text variant="footnote" color="muted" numberOfLines={2}>
        {label}
      </Text>
      {hint ? (
        <Text variant="caption" color="muted" numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
  const a11y = [label, value, hint].filter(Boolean).join(", ");
  if (!onPress)
    return (
      <View style={styles.cell} accessible accessibilityLabel={a11y}>
        {body(false)}
      </View>
    );
  return (
    <Pressable
      style={styles.cell}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={a11y}
    >
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

export function KpiGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  cell: { flexBasis: "47%", flexGrow: 1 },
  card: { borderRadius: radius.lg, padding: space.lg, gap: 4, minHeight: 112 },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center", marginBottom: 4 },
});
