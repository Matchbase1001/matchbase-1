import { Minus, Plus } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

interface StepperProps {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  compact?: boolean;
}

/**
 * Increment/decrement control. Exposed to VoiceOver as an adjustable element so users
 * swipe up/down to change the value.
 */
export function Stepper({ label, value, onChange, min, max, step, format = String, compact }: StepperProps) {
  const { colors } = useTheme();
  const set = (v: number) => {
    const next = Math.min(max, Math.max(min, v));
    if (next === value) return;
    haptic.tap();
    onChange(next);
  };
  const shown = format(value);
  return (
    <View
      style={[styles.wrap, compact && styles.compact]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: shown }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => set(e.nativeEvent.actionName === "increment" ? value + step : value - step)}
    >
      {!compact ? (
        <Text variant="body" style={styles.label}>
          {label}
        </Text>
      ) : null}
      <View style={[styles.control, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <StepButton icon="minus" disabled={value <= min} onPress={() => set(value - step)} />
        <Text variant="body" weight="600" style={styles.value} numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {shown}
        </Text>
        <StepButton icon="plus" disabled={value >= max} onPress={() => set(value + step)} />
      </View>
    </View>
  );
}

function StepButton({ icon, disabled, onPress }: { icon: "plus" | "minus"; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const Icon = icon === "plus" ? Plus : Minus;
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={({ pressed }) => [styles.btn, pressed && { backgroundColor: colors.primarySoft }]}>
      <Icon size={18} color={disabled ? colors.borderStrong : colors.primary} strokeWidth={2.4} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", gap: space.md },
  compact: { gap: 0 },
  label: { flex: 1 },
  control: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: radius.sm, overflow: "hidden" },
  btn: { width: 40, height: 38, alignItems: "center", justifyContent: "center" },
  value: { minWidth: 84, textAlign: "center" },
});
