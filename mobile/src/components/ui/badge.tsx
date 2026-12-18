import type { Tone } from "@contracts";
import { CircleCheck, CircleDashed, CircleX, Clock, Sparkles, TriangleAlert, type LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { radius, toneColors, useTheme } from "@/theme";
import { Text } from "./text";

const TONE_ICON: Record<Tone, LucideIcon> = {
  positive: CircleCheck,
  warning: TriangleAlert,
  danger: CircleX,
  primary: Clock,
  intelligence: Sparkles,
  neutral: CircleDashed,
};

/**
 * Status pill: tone colour plus an icon plus a text label, so meaning never depends on
 * colour alone.
 */
export function Badge({ label, tone = "neutral", icon, showIcon = true }: { label: string; tone?: Tone; icon?: LucideIcon; showIcon?: boolean }) {
  const { colors } = useTheme();
  const c = toneColors(colors, tone);
  const Icon = icon ?? TONE_ICON[tone];
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]} accessible accessibilityLabel={label}>
      {showIcon ? <Icon size={13} color={c.fg} strokeWidth={2.4} /> : null}
      <Text variant="caption" weight="600" style={{ color: c.fg }} maxFontSizeMultiplier={1.6}>
        {label}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
});
