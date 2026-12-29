import type { ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { haptic } from "@/lib/haptics";
import { LOGO, radius, space, useTheme } from "@/theme";
import { Text } from "./text";

/** The deep-blue panel at the top of Today and Teams, with the logo's blue and mint circles behind it. */
export function Hero({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.hero, { backgroundColor: colors.hero }, style]}>
      <View pointerEvents="none" style={[styles.blob1, { backgroundColor: LOGO.blue }]} />
      <View pointerEvents="none" style={[styles.blob2, { backgroundColor: LOGO.teal }]} />
      <View style={styles.body}>{children}</View>
    </View>
  );
}

/** Small translucent label on the hero, e.g. "Next shift · starts in 1h 20m". */
export function HeroChip({ label, dot }: { label: string; dot?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: colors.heroSoft }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <Text variant="caption" weight="700" style={{ color: "#FFFFFF" }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Pill button for use on the hero panel. */
export function HeroButton({ label, onPress, icon, solid }: { label: string; onPress: () => void; icon?: ReactNode; solid?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      style={({ pressed }) => [styles.button, { backgroundColor: solid ? colors.mint : colors.heroSoft, opacity: pressed ? 0.8 : 1 }]}
    >
      {icon}
      <Text variant="subhead" weight="700" style={{ color: solid ? "#04332B" : "#FFFFFF" }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A figure on the hero panel, e.g. "12h · rostered". */
export function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="headline" weight="800" style={{ color: "#FFFFFF" }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text variant="caption" color="heroMuted" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stat: { flex: 1, backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 16, paddingVertical: 10, paddingHorizontal: 10, gap: 2 },
  hero: { borderRadius: radius.xl, overflow: "hidden" },
  blob1: { position: "absolute", width: 230, height: 230, borderRadius: 115, right: -100, top: -110, opacity: 0.42 },
  blob2: { position: "absolute", width: 84, height: 84, borderRadius: 42, right: -18, top: 70, opacity: 0.22 },
  body: { padding: space.xl, gap: space.xs },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, maxWidth: "100%" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  button: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, minHeight: 40, borderRadius: radius.pill },
});
