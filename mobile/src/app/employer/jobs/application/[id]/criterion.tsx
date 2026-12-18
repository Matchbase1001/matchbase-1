import { useLocalSearchParams } from "expo-router";
import { FileText, Sparkles } from "lucide-react-native";
import { useApplicationDetail } from "@/api/queries";
import { Badge, Card, EmptyState, HStack, Screen, SkeletonList, Text, VStack } from "@/components/ui";
import { CRITERION_TONE } from "@/lib/format";
import { space, useTheme } from "@/theme";

/** Match explanation for one criterion: status, the evidence it rests on, and how it was scored. */
export default function CriterionSheet() {
  const { id, req } = useLocalSearchParams<{ id: string; req: string }>();
  const { colors } = useTheme();
  const query = useApplicationDetail(id);
  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={1} />
      </Screen>
    );
  }
  const c = query.data?.match.criteria.find((x) => x.requirementId === req);
  if (!c) {
    return (
      <Screen>
        <EmptyState icon={FileText} title="Criterion not found" body="The job's requirements may have changed. Pull to refresh the candidate." />
      </Screen>
    );
  }
  return (
    <Screen>
      <VStack gap={space.sm}>
        <Text variant="caption" color="muted">
          {c.kind === "essential" ? "ESSENTIAL REQUIREMENT" : `PREFERRED · WEIGHT ${c.weight}`}
        </Text>
        <Text variant="title3" accessibilityRole="header">
          {c.label}
        </Text>
        <Badge label={c.statusLabel} tone={CRITERION_TONE[c.status]} />
      </VStack>
      <Card>
        <HStack>
          <Sparkles size={16} color={colors.intelligence} />
          <Text variant="headline">Why</Text>
        </HStack>
        <Text variant="subhead">{c.explanation}</Text>
        {c.kind === "preferred" ? (
          <Text variant="footnote" color="intelligenceText" weight="600">
            Scored {Math.round(c.score * 100)}% of this criterion&apos;s weight
          </Text>
        ) : null}
        {c.compromise ? (
          <Text variant="footnote" color="muted">
            Possible compromise: {c.compromise}
          </Text>
        ) : null}
      </Card>
      <Card>
        <HStack>
          <FileText size={16} color={colors.primary} />
          <Text variant="headline">Evidence</Text>
        </HStack>
        {c.evidence ? (
          <>
            <Badge label={c.evidence.sourceLabel} tone={c.evidence.source === "verified" || c.evidence.source === "employer_confirmed" ? "positive" : "neutral"} />
            <Text variant="subhead">{c.evidence.detail}</Text>
          </>
        ) : (
          <Text variant="subhead" color="muted">
            No information yet. You can ask the candidate a clarifying question.
          </Text>
        )}
      </Card>
    </Screen>
  );
}
