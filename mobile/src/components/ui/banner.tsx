import type { Tone } from "@contracts";
import { CircleCheck, FlaskConical, Info, Sparkles, TriangleAlert, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { radius, space, toneColors, useTheme } from "@/theme";
import { Text } from "./text";

const ICONS: Partial<Record<Tone, LucideIcon>> = { warning: TriangleAlert, danger: TriangleAlert, positive: CircleCheck, intelligence: Sparkles };

export function Banner({ title, body, tone = "neutral", icon, children }: { title?: string; body?: string; tone?: Tone; icon?: LucideIcon; children?: ReactNode }) {
  const { colors } = useTheme();
  const c = toneColors(colors, tone);
  const Icon = icon ?? ICONS[tone] ?? Info;
  return (
    <View style={[styles.wrap, { backgroundColor: c.bg }]} accessible accessibilityRole={tone === "danger" ? "alert" : "summary"}>
      <Icon size={18} color={c.fg} style={styles.icon} />
      <View style={styles.body}>
        {title ? (
          <Text variant="subhead" weight="600" style={{ color: c.fg }}>
            {title}
          </Text>
        ) : null}
        {body ? (
          <Text variant="footnote" style={{ color: tone === "neutral" ? colors.muted : c.fg }}>
            {body}
          </Text>
        ) : null}
        {children}
      </View>
    </View>
  );
}

/** Labels seeded demo data, as the web app does. */
export function DemoBanner({ body = "You're exploring seeded demo data. Changes stay on this server only." }: { body?: string }) {
  return <Banner tone="warning" icon={FlaskConical} title="Demo" body={body} />;
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", gap: space.sm + 2, padding: space.md, borderRadius: radius.md },
  icon: { marginTop: 1 },
  body: { flex: 1, gap: 2 },
});
