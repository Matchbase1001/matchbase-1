import { StyleSheet, Switch, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";
import { Text } from "./text";

export function SwitchRow({ title, subtitle, value, onValueChange, disabled }: { title: string; subtitle?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.row}>
      <View style={styles.body}>
        <Text variant="body">{title}</Text>
        {subtitle ? (
          <Text variant="footnote" color="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          haptic.tap();
          onValueChange(v);
        }}
        trackColor={{ true: colors.primary, false: colors.borderStrong }}
        accessibilityLabel={title}
        accessibilityHint={subtitle}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 52 },
  body: { flex: 1, gap: 2 },
});
