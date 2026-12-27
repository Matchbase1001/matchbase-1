import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { haptic } from "@/lib/haptics";
import { elevation, radius, space, useTheme } from "@/theme";
import { Text } from "./text";

type Tone = "primary" | "intelligence" | "warning" | "danger";

/** Initials in a soft circle. */
export function Avatar({ name, size = 40, tone = "primary" }: { name: string; size?: number; tone?: Tone }) {
  const { colors } = useTheme();
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?";
  const c = toneOf(colors, tone);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg, alignItems: "center", justifyContent: "center" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text weight="700" style={{ color: c.fg, fontSize: size * 0.36, lineHeight: size * 0.44 }} maxFontSizeMultiplier={1}>
        {initials}
      </Text>
    </View>
  );
}

function toneOf(colors: ReturnType<typeof useTheme>["colors"], tone: Tone) {
  return {
    primary: { bg: colors.primarySoft, fg: colors.primary },
    intelligence: { bg: colors.intelligenceSoft, fg: colors.intelligenceText },
    warning: { bg: colors.warningBg, fg: colors.warningFg },
    danger: { bg: colors.dangerBg, fg: colors.dangerFg },
  }[tone];
}

/**
 * A square-ish card for a number or a shortcut: optional icon chip, label, big value,
 * a hint and a progress bar. Lay two side by side with <TileRow>.
 */
export function Tile({
  label,
  value,
  suffix,
  hint,
  hintTone,
  icon: Icon,
  tone = "primary",
  progress,
  onPress,
  accessibilityLabel,
  children,
}: {
  label: string;
  value?: string;
  suffix?: string;
  hint?: string;
  hintTone?: "primary" | "positive" | "warning" | "danger" | "muted";
  icon?: LucideIcon;
  tone?: Tone;
  /** 0–1 */
  progress?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  const c = toneOf(colors, tone);
  const hintColor = { primary: colors.primary, positive: colors.positiveFg, warning: colors.warningFg, danger: colors.dangerFg, muted: colors.muted }[hintTone ?? "muted"];
  const body = (pressed: boolean) => (
    <View style={[styles.tile, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface }, elevation(colors)]}>
      {Icon ? (
        <View style={[styles.icon, { backgroundColor: c.bg }]}>
          <Icon size={18} color={c.fg} strokeWidth={2.2} />
        </View>
      ) : null}
      <Text variant={value ? "footnote" : "headline"} color={value ? "muted" : "foreground"} weight={value ? "600" : "700"} numberOfLines={2}>
        {label}
      </Text>
      {value ? (
        <Text variant="title2" weight="800" numberOfLines={1} maxFontSizeMultiplier={1.4}>
          {value}
          {suffix ? (
            <Text variant="subhead" color="muted" weight="600">
              {suffix}
            </Text>
          ) : null}
        </Text>
      ) : null}
      {progress !== undefined ? (
        <View style={[styles.track, { backgroundColor: colors.primarySoft }]}>
          <View style={[styles.fill, { width: `${Math.round(Math.max(0, Math.min(1, progress)) * 100)}%`, backgroundColor: colors.primary }]} />
        </View>
      ) : null}
      {hint ? (
        <Text variant="caption" weight="600" style={{ color: hintColor }} numberOfLines={2}>
          {hint}
        </Text>
      ) : null}
      {children}
    </View>
  );
  const a11y = accessibilityLabel ?? [label, value && `${value}${suffix ?? ""}`, hint].filter(Boolean).join(", ");
  if (!onPress)
    return (
      <View style={styles.cell} accessible accessibilityLabel={a11y}>
        {body(false)}
      </View>
    );
  return (
    <Pressable
      style={styles.cell}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      onPress={() => {
        haptic.tap();
        onPress();
      }}
    >
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

export function TileRow({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  cell: { flexBasis: "46%", flexGrow: 1 },
  tile: { borderRadius: radius.lg, padding: space.lg, gap: 6, minHeight: 104 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  track: { height: 8, borderRadius: 4, overflow: "hidden", marginTop: 2 },
  fill: { height: 8, borderRadius: 4 },
});
