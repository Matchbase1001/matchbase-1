import { ChevronRight, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";
import { Text } from "./text";

interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Right-aligned secondary value, e.g. a count or setting. */
  value?: string;
  icon?: LucideIcon;
  iconTone?: "primary" | "intelligence" | "muted" | "danger";
  accessory?: ReactNode;
  /** Content below the title (badges, meta). */
  children?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  accessibilityHint?: string;
  disabled?: boolean;
}

export function ListRow({ title, subtitle, value, icon: Icon, iconTone = "primary", accessory, children, onPress, chevron = !!onPress, destructive, accessibilityHint, disabled }: ListRowProps) {
  const { colors } = useTheme();
  const iconColor = { primary: colors.primary, intelligence: colors.intelligence, muted: colors.muted, danger: colors.dangerFg }[iconTone];
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && { backgroundColor: colors.surfaceSubtle }]}>
      {Icon ? <Icon size={22} color={destructive ? colors.dangerFg : iconColor} strokeWidth={2} /> : null}
      <View style={styles.body}>
        <Text variant="body" color={destructive ? "dangerFg" : "foreground"} weight={children ? "600" : undefined}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="subhead" color="muted">
            {subtitle}
          </Text>
        ) : null}
        {children}
      </View>
      {value ? (
        <Text variant="body" color="muted" style={styles.value}>
          {value}
        </Text>
      ) : null}
      {accessory}
      {chevron ? <ChevronRight size={18} color={colors.borderStrong} /> : null}
    </View>
  );
  if (!onPress) return <View accessible={!!(title || subtitle)}>{content(false)}</View>;
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(", ")}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
    >
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 48 },
  body: { flex: 1, gap: 2 },
  value: { flexShrink: 0, maxWidth: "45%", textAlign: "right" },
});
