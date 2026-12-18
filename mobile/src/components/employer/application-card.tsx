import type { ApplicationListItem } from "@contracts";
import { MessageCircleQuestionMark, Sparkles } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Badge, HStack, Text } from "@/components/ui";
import { ESSENTIAL_TONE, relativeTime } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

export function preferenceText(score: number | null, coverage: number): string {
  if (score === null) return "No preferred criteria";
  return `Preferences ${score}%${coverage < 1 ? ` · ${Math.round(coverage * 100)}% known` : ""}`;
}

export function ApplicationCard({ app, onPress }: { app: ApplicationListItem; onPress: () => void }) {
  const { colors } = useTheme();
  const pref = preferenceText(app.score, app.coverage);
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${app.candidateName}. ${app.essentialLabel}. ${pref}. Stage ${app.stageLabel}.${app.missingCount ? ` ${app.missingCount} unknown.` : ""}`}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{app.candidateName}</Text>
          <Text variant="footnote" color="muted" numberOfLines={2}>
            {[app.headline, app.location].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <Text variant="caption" color="muted">
          {app.stageLabel}
        </Text>
      </View>
      <HStack wrap gap={space.sm}>
        <Badge label={app.essentialLabel} tone={ESSENTIAL_TONE[app.essential]} />
        {app.overridden ? <Badge label="Reviewer override" tone="neutral" /> : null}
        {app.markedForReview ? <Badge label="Marked for review" tone="primary" /> : null}
      </HStack>
      <HStack gap={4}>
        <Sparkles size={13} color={colors.intelligence} />
        <Text variant="footnote" color="intelligenceText" weight="600">
          {pref}
        </Text>
      </HStack>
      {app.firstMissing ? (
        <HStack gap={4} style={{ alignItems: "flex-start" }}>
          <MessageCircleQuestionMark size={13} color={colors.warningFg} style={{ marginTop: 2 }} />
          <Text variant="footnote" color="muted" style={{ flex: 1 }} numberOfLines={2}>
            Unknown: {app.firstMissing}
            {app.missingCount > 1 ? ` (+${app.missingCount - 1} more)` : ""}
            {app.pendingClarifications ? " · question sent" : ""}
          </Text>
        </HStack>
      ) : null}
      <Text variant="caption" color="muted">
        Applied {relativeTime(app.appliedAt)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  top: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
});
