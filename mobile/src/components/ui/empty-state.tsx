import type { LucideIcon } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { space, useTheme } from "@/theme";
import { Button } from "./button";
import { Text } from "./text";

/** Empty states always offer the next useful action when there is one. */
export function EmptyState({ icon: Icon, title, body, actionLabel, onAction }: { icon: LucideIcon; title: string; body?: string; actionLabel?: string; onAction?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap} accessible={!actionLabel} accessibilityLabel={[title, body].filter(Boolean).join(". ")}>
      <View style={[styles.icon, { backgroundColor: colors.primarySoft }]}>
        <Icon size={26} color={colors.primary} />
      </View>
      <Text variant="title3" center accessibilityRole="header">
        {title}
      </Text>
      {body ? (
        <Text variant="subhead" color="muted" center>
          {body}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View style={styles.action}>
          <Button label={actionLabel} onPress={onAction} variant="secondary" fullWidth={false} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", gap: space.sm, paddingVertical: space.xxl, paddingHorizontal: space.xl },
  icon: { width: 56, height: 56, borderRadius: 28, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  action: { marginTop: space.sm },
});
