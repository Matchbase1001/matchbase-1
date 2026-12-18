import type { ApplicationSort } from "@contracts";
import { DEFAULT_PIPELINE, ESSENTIAL_LABELS } from "@domain/labels";
import type { EssentialOutcome, PipelineStage } from "@domain/types";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl } from "react-native";
import { useJobApplications } from "@/api/queries";
import { ApplicationCard } from "@/components/employer/application-card";
import { Chip, ChipBar, EmptyState, ErrorState, SkeletonList, Text, useRefresh, VStack } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { pluralise } from "@/lib/format";
import { space, useTheme } from "@/theme";

const ESSENTIALS: EssentialOutcome[] = ["meets", "insufficient_info", "needs_review", "does_not_meet"];
const SORTS: { value: ApplicationSort; label: string }[] = [
  { value: "score", label: "Best match" },
  { value: "recent", label: "Newest" },
  { value: "missing", label: "Most unknowns" },
  { value: "name", label: "Name" },
];

export default function JobApplications() {
  const params = useLocalSearchParams<{ jobId: string; essential?: string }>();
  const { colors } = useTheme();
  const [essential, setEssential] = useState<EssentialOutcome | undefined>(ESSENTIALS.find((e) => e === params.essential));
  const [stage, setStage] = useState<PipelineStage | undefined>();
  const [missing, setMissing] = useState(false);
  const [sort, setSort] = useState<ApplicationSort>("score");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const query = useJobApplications(params.jobId, { essential, stage, missing, sort, q: q || undefined });
  const items = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data]);
  const first = query.data?.pages[0];
  const refresh = useRefresh(() => query.refetch());
  const filtered = !!(essential || stage || missing || q);

  return (
    <>
      <Stack.Screen options={{ headerSearchBarOptions: { placeholder: "Search candidates", hideWhenScrolling: false, onChangeText: (e) => setSearch(e.nativeEvent.text), onCancelButtonPress: () => setSearch("") } }} />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 }}
        data={query.isError ? [] : items}
        keyExtractor={(a) => a.id}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} />}
        onEndReachedThreshold={0.6}
        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()}
        ListHeaderComponent={
          <VStack gap={space.sm}>
            <ChipBar>
              <Chip label="All" selected={!essential} onPress={() => setEssential(undefined)} />
              {ESSENTIALS.map((e) => (
                <Chip key={e} label={`${ESSENTIAL_LABELS[e]}${first ? ` ${first.facets.essential[e]}` : ""}`} selected={essential === e} onPress={() => setEssential(essential === e ? undefined : e)} />
              ))}
            </ChipBar>
            <ChipBar>
              <Chip label={`Has unknowns${first ? ` ${first.facets.missing}` : ""}`} selected={missing} onPress={() => setMissing(!missing)} />
              {DEFAULT_PIPELINE.map((s) => (
                <Chip key={s.id} label={s.label} selected={stage === s.id} onPress={() => setStage(stage === s.id ? undefined : s.id)} />
              ))}
            </ChipBar>
            <ChipBar>
              {SORTS.map((s) => (
                <Chip key={s.value} label={`Sort: ${s.label}`} selected={sort === s.value} onPress={() => setSort(s.value)} />
              ))}
            </ChipBar>
            {first ? (
              <Text variant="footnote" color="muted" accessibilityLiveRegion="polite">
                {pluralise(first.total, "candidate")}
                {filtered ? " match these filters" : ""}. Results support review; a person makes every decision.
              </Text>
            ) : null}
          </VStack>
        }
        renderItem={({ item }) => <ApplicationCard app={item} onPress={() => router.push(`/employer/jobs/application/${item.id}`)} />}
        ListEmptyComponent={
          query.isPending ? (
            <SkeletonList />
          ) : query.isError ? (
            <ErrorState error={query.error} onRetry={() => query.refetch()} />
          ) : (
            <EmptyState
              icon={Users}
              title={filtered ? "No candidates match" : "No applications yet"}
              body={filtered ? "Try removing a filter." : "Share the job's application link from the web dashboard."}
              actionLabel={filtered ? "Clear filters" : undefined}
              onAction={() => {
                setEssential(undefined);
                setStage(undefined);
                setMissing(false);
              }}
            />
          )
        }
        ListFooterComponent={query.isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: space.lg }} /> : null}
      />
    </>
  );
}
