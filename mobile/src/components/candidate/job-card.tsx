import type { JobListItem } from "@contracts";
import { MapPin, Sparkles } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { Badge, HStack, Text } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

export function JobCard({ job, onPress }: { job: JobListItem; onPress: () => void }) {
  const { colors } = useTheme();
  const preferences = job.fit.total ? `${job.fit.alignedCount} of ${job.fit.total} of your preferences` : "Add preferences to compare";
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${job.title} at ${job.orgName}. ${job.location}. ${job.salaryLabel}. Essentials: ${job.fit.headline.label}. ${preferences}.${job.applied ? " Applied." : ""}`}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface, borderColor: colors.border }]}
    >
      <View style={styles.titleRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{job.title}</Text>
          <Text variant="subhead" color="muted">
            {job.orgName}
          </Text>
        </View>
        {job.applied ? <Badge label="Applied" tone="primary" /> : null}
      </View>
      <HStack gap={6}>
        <MapPin size={14} color={colors.muted} />
        <Text variant="footnote" color="muted" style={{ flex: 1 }}>
          {job.location} · {job.arrangementLabel} · {job.employmentTypeLabel}
        </Text>
      </HStack>
      <Text variant="subhead" weight="600">
        {job.salaryLabel}
      </Text>
      <HStack wrap gap={space.sm}>
        <Badge label={job.fit.headline.label} tone={job.fit.headline.tone} />
        <HStack gap={4}>
          <Sparkles size={13} color={colors.intelligence} />
          <Text variant="footnote" color="intelligenceText" weight="500">
            {preferences}
          </Text>
        </HStack>
      </HStack>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
});
