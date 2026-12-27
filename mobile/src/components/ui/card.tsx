import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import { elevation, radius, space, useTheme } from "@/theme";
import { Text } from "./text";

/** Rounded surface with a soft lift. The outer view carries the shadow; the inner one clips pressed rows to the corners. */
export function Card({ children, style, padded = true }: { children: ReactNode; style?: ViewStyle; padded?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surface }, elevation(colors), style]}>
      <View style={[styles.clip, padded && styles.padded]}>{children}</View>
    </View>
  );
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
            <Text variant="headline" weight="800" accessibilityRole="header" style={styles.headerText}>
              {title}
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
  card: { borderRadius: radius.lg },
  clip: { borderRadius: radius.lg, overflow: "hidden" },
  padded: { padding: space.lg, gap: space.md },
  section: { gap: space.sm },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", paddingHorizontal: space.xs, gap: space.sm },
  headerText: { letterSpacing: -0.2, flexShrink: 1 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: space.lg },
  footer: { paddingHorizontal: space.xs },
});
