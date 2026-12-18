import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { radius, space, useTheme } from "@/theme";
import { Text } from "./text";

export function Card({ children, style, padded = true }: { children: ReactNode; style?: ViewStyle; padded?: boolean }) {
  const { colors } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, padded && styles.padded, style]}>{children}</View>;
}

/**
 * iOS grouped list section: optional header and footer text around a card whose rows
 * are separated by hairlines.
 */
export function Section({ title, footer, children, action }: { title?: string; footer?: string; children: ReactNode; action?: ReactNode }) {
  const { colors } = useTheme();
  const rows = Children.toArray(children).filter((c) => isValidElement(c));
  return (
    <View style={styles.section}>
      {title || action ? (
        <View style={styles.header}>
          {title ? (
            <Text variant="footnote" color="muted" weight="600" accessibilityRole="header" style={styles.headerText}>
              {title.toUpperCase()}
            </Text>
          ) : (
            <View />
          )}
          {action}
        </View>
      ) : null}
      <Card padded={false}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 ? <View style={[styles.separator, { backgroundColor: colors.border }]} /> : null}
            {row}
          </Fragment>
        ))}
      </Card>
      {footer ? (
        <Text variant="footnote" color="muted" style={styles.footer}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  padded: { padding: space.lg, gap: space.md },
  section: { gap: space.sm },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: space.lg },
  headerText: { letterSpacing: 0.3 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.lg },
  footer: { paddingHorizontal: space.lg },
});
