import type { EmployerJobSummary } from "@contracts";
import { router, Stack } from "expo-router";
import { Briefcase, Plus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useEmployerJobs } from "@/api/queries";
import { Badge, Button, Chip, ChipBar, EmptyState, ErrorState, HStack, SkeletonList, Text, useRefresh } from "@/components/ui";
import { pluralise } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { useDebounced } from "@/lib/hooks";
import { radius, space, useTheme } from "@/theme";

type Status = EmployerJobSummary["status"] | "all";
const STATUS_TONE = { open: "positive", paused: "warning", draft: "neutral", closed: "neutral" } as const;
const STATUS_LABEL = { open: "Open", paused: "Paused", draft: "Draft", closed: "Closed" } as const;

export default function Jobs() {
  const { colors } = useTheme();
  const query = useEmployerJobs();
  const [status, setStatus] = useState<Status>("open");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim().toLowerCase(), 150);
  const refresh = useRefresh(() => query.refetch());
  const items = useMemo(() => (query.data?.items ?? []).filter((j) => (status === "all" || j.status === status) && (!q || j.title.toLowerCase().includes(q) || j.location.toLowerCase().includes(q))), [query.data, status, q]);

  return (
    <>
      <Stack.Screen options={{ headerSearchBarOptions: { placeholder: "Search jobs", hideWhenScrolling: false, onChangeText: (e) => setSearch(e.nativeEvent.text), onCancelButtonPress: () => setSearch("") } }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 }}
        data={items}
        keyExtractor={(j) => j.id}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} />}
        ListHeaderComponent={
          <View style={{ gap: space.md }}>
          <Button label="New job" icon={Plus} variant="secondary" onPress={() => router.push("/employer/jobs/new")} />
          <ChipBar>
            {(["open", "paused", "draft", "closed", "all"] as Status[]).map((s) => (
              <Chip key={s} label={s === "all" ? "All" : STATUS_LABEL[s]} selected={status === s} onPress={() => setStatus(s)} />
            ))}
          </ChipBar>
          </View>
        }
        renderItem={({ item }) => <JobRow job={item} />}
        ListEmptyComponent={
          query.isPending ? (
            <SkeletonList />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : (
            <EmptyState icon={Briefcase} title="No jobs here" body="Create a job here, or on the website for detailed requirements and questions." actionLabel="Create a job" onAction={() => router.push("/employer/jobs/new")} />
          )
        }
      />
    </>
  );
}

function JobRow({ job }: { job: EmployerJobSummary }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        router.push(`/employer/jobs/${job.id}`);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${job.title}, ${STATUS_LABEL[job.status]}. ${pluralise(job.applications, "application")}, ${job.meets} meet essentials, ${job.missingInfo} missing information.`}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface, borderColor: colors.border }]}
    >
      <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start" }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="headline">{job.title}</Text>
          <Text variant="footnote" color="muted">
            {job.location} · {job.employmentTypeLabel}
          </Text>
        </View>
        <Badge label={STATUS_LABEL[job.status]} tone={STATUS_TONE[job.status]} />
      </View>
      <HStack wrap gap={space.md}>
        <Text variant="footnote" weight="600">
          {pluralise(job.applications, "application")}
        </Text>
        <Text variant="footnote" color="intelligenceText" weight="600">
          {job.meets} meet essentials
        </Text>
        <Text variant="footnote" color="warningFg" weight="600">
          {job.missingInfo} missing info
        </Text>
        {job.newLast7d ? (
          <Text variant="footnote" color="primary" weight="600">
            {job.newLast7d} new
          </Text>
        ) : null}
      </HStack>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.sm },
});
