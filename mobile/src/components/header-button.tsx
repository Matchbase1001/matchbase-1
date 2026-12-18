import type { LucideIcon } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { useTheme } from "@/theme";

export function HeaderButton({ icon: Icon, label, onPress, badge }: { icon: LucideIcon; label: string; onPress: () => void; badge?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.btn}
    >
      <Icon size={22} color={colors.primary} />
      {badge ? <View style={[styles.dot, { backgroundColor: colors.dangerFg, borderColor: colors.background }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { padding: 4 },
  dot: { position: "absolute", top: 3, right: 3, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
});
