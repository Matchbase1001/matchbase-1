import type { PreferenceStatus, Tone, TwoWayFit } from "@contracts";
import { Building, Sparkles, UserRound } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { Badge, Card, HStack, Text } from "@/components/ui";
import { CRITERION_TONE } from "@/lib/format";
import { space, useTheme } from "@/theme";

const PREF: Record<PreferenceStatus, { label: string; tone: Tone }> = {
  aligned: { label: "Aligned", tone: "positive" },
  partial: { label: "Partly", tone: "warning" },
  misaligned: { label: "Doesn't match", tone: "danger" },
  unknown: { label: "Not stated", tone: "neutral" },
};

/**
 * Two separate, explainable dimensions: what the employer requires of you, and how the
 * role fits what you asked for. Never combined into one score.
 */
export function TwoWayFitView({ fit }: { fit: TwoWayFit }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <Card>
        <HStack>
          <Building size={18} color={colors.primary} />
          <Text variant="headline" style={{ flex: 1 }} accessibilityRole="header">
            The employer&apos;s essentials
          </Text>
        </HStack>
        <Badge label={fit.employerSide.headline.label} tone={fit.employerSide.headline.tone} />
        {fit.employerSide.criteria.length === 0 ? (
          <Text variant="subhead" color="muted">
            This role has no listed requirements yet.
          </Text>
        ) : (
          fit.employerSide.criteria.map((c) => (
            <View key={c.requirementId} style={[styles.item, { borderTopColor: colors.border }]}>
              <HStack wrap>
                <Text variant="subhead" weight="600" style={{ flexShrink: 1 }}>
                  {c.label}
                </Text>
                {c.essential ? <Text variant="caption" color="muted">ESSENTIAL</Text> : null}
              </HStack>
              <Badge label={c.statusLabel} tone={CRITERION_TONE[c.status]} />
              {c.detail ? (
                <Text variant="footnote" color="muted">
                  {c.detail}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </Card>

      <Card>
        <HStack>
          <UserRound size={18} color={colors.intelligence} />
          <Text variant="headline" style={{ flex: 1 }} accessibilityRole="header">
            How it fits what you want
          </Text>
        </HStack>
        <HStack gap={6}>
          <Sparkles size={14} color={colors.intelligence} />
          <Text variant="subhead" color="intelligenceText" weight="600">
            {fit.candidateSide.total ? `${fit.candidateSide.alignedCount} of ${fit.candidateSide.total} preferences aligned` : "No preferences to compare yet"}
          </Text>
        </HStack>
        <Text variant="footnote" color="muted">
          {fit.candidateSide.summary}
        </Text>
        {fit.candidateSide.dimensions.map((d) => (
          <View key={d.key} style={[styles.item, { borderTopColor: colors.border }]}>
            <HStack>
              <Text variant="subhead" weight="600" style={{ flex: 1 }}>
                {d.label}
              </Text>
              <Badge label={PREF[d.status].label} tone={PREF[d.status].tone} />
            </HStack>
            <Text variant="footnote" color="muted">
              {d.explanation}
            </Text>
          </View>
        ))}
      </Card>
      <Text variant="footnote" color="muted">
        Matching uses only job-related information you&apos;ve shared. It never uses photos, names or protected characteristics, and it doesn&apos;t reject anyone automatically.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { gap: 4, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
