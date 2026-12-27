import type { LucideIcon } from "lucide-react-native";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

type Variant = "primary" | "secondary" | "destructive" | "plain";

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  size?: "regular" | "small";
  accessibilityHint?: string;
  fullWidth?: boolean;
}

export function Button({ label, onPress, variant = "primary", icon: Icon, loading, disabled, size = "regular", accessibilityHint, fullWidth = true }: ButtonProps) {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.primary, pressed: colors.primaryPressed, fg: colors.primaryForeground, border: colors.primary },
    secondary: { bg: colors.surface, pressed: colors.surfaceSubtle, fg: colors.primary, border: colors.border },
    destructive: { bg: colors.surface, pressed: colors.dangerBg, fg: colors.dangerFg, border: colors.border },
    plain: { bg: "transparent", pressed: colors.primarySoft, fg: colors.primary, border: "transparent" },
  }[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={() => {
        haptic.impact();
        onPress();
      }}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      style={({ pressed }) => [
        styles.base,
        size === "small" ? styles.small : styles.regular,
        fullWidth ? styles.full : null,
        { backgroundColor: pressed ? palette.pressed : palette.bg, borderColor: palette.border, opacity: disabled ? 0.45 : 1 },
      ]}
    >
      <View style={styles.inner}>
        {loading ? <ActivityIndicator color={palette.fg} /> : Icon ? <Icon size={size === "small" ? 16 : 18} color={palette.fg} strokeWidth={2.2} /> : null}
        <Text variant={size === "small" ? "subhead" : "headline"} weight="600" style={{ color: palette.fg }} numberOfLines={2} center>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: radius.md, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  regular: { minHeight: 50, paddingHorizontal: space.lg, paddingVertical: space.sm },
  small: { minHeight: 38, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill },
  full: { alignSelf: "stretch" },
  inner: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
