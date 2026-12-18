import type { CandidateDashboard } from "@contracts";
import { router, Stack } from "expo-router";
import { Bell, Compass, MessageCircleQuestionMark } from "lucide-react-native";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, View } from "react-native";
import { useCandidateDashboard, useJobs, useNotifications } from "@/api/queries";
import { JobCard } from "@/components/candidate/job-card";
import { HeaderButton } from "@/components/header-button";
import { Banner, Chip, ChipBar, DemoBanner, EmptyState, ErrorState, SkeletonList, Text, useRefresh, VStack } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { pluralise } from "@/lib/format";
import { space, useTheme } from "@/theme";

export default function Discover() {
  const { colors } = useTheme();
  const [search, setSearch] = useState("");
  const [city, setCity] = useState<string | undefined>();
  const [fit, setFit] = useState<"all" | "good">("all");
  const q = useDebounced(search.trim());
  const dashboard = useCandidateDashboard();
  const notifications = useNotifications();
  const jobs = useJobs({ q: q || undefined, city, fit });
  const items = useMemo(() => jobs.data?.pages.flatMap((p) => p.items) ?? [], [jobs.data]);
  const cities = jobs.data?.pages[0]?.cities ?? [];
  const total = jobs.data?.pages[0]?.total ?? 0;
  const refresh = useRefresh(() => Promise.all([jobs.refetch(), dashboard.refetch(), notifications.refetch()]));

  return (
    <>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: "Search roles or employers",
            autoCapitalize: "none",
            hideWhenScrolling: false,
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setSearch(""),
          },
          headerRight: () => <HeaderButton icon={Bell} label="Notifications" badge={!!notifications.data?.unread} onPress={() => router.push("/candidate/discover/notifications")} />,
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 }}
        data={jobs.isError ? [] : items}
        keyExtractor={(j) => j.id}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => jobs.hasNextPage && !jobs.isFetchingNextPage && jobs.fetchNextPage()}
        ListHeaderComponent={
          <VStack gap={space.md}>
            {dashboard.data ? <Summary data={dashboard.data} /> : null}
            <ChipBar>
              <Chip label="All roles" selected={fit === "all"} onPress={() => setFit("all")} />
              <Chip label="Meets essentials" selected={fit === "good"} onPress={() => setFit(fit === "good" ? "all" : "good")} />
              {cities.map((c) => (
                <Chip key={c} label={c} selected={city === c} onPress={() => setCity(city === c ? undefined : c)} />
              ))}
            </ChipBar>
            {jobs.data ? (
              <Text variant="footnote" color="muted" accessibilityLiveRegion="polite">
                {pluralise(total, "role")}
              </Text>
            ) : null}
          </VStack>
        }
        renderItem={({ item }) => <JobCard job={item} onPress={() => router.push(`/candidate/discover/job/${item.id}`)} />}
        ListEmptyComponent={
          jobs.isPending ? (
            <SkeletonList />
          ) : jobs.isError ? (
            <ErrorState error={jobs.error} onRetry={() => jobs.refetch()} />
          ) : (
            <EmptyState
              icon={Compass}
              title="No roles match"
              body="Try a different search or clear the filters."
              actionLabel="Clear filters"
              onAction={() => {
                setCity(undefined);
                setFit("all");
              }}
            />
          )
        }
        ListFooterComponent={jobs.isFetchingNextPage ? <ActivityIndicator style={{ marginVertical: space.lg }} /> : null}
      />
    </>
  );
}

function Summary({ data }: { data: CandidateDashboard }) {
  return (
    <VStack gap={space.md}>
      {data.isDemo ? <DemoBanner /> : null}
      <View style={{ gap: 2 }}>
        <Text variant="title3">Hi {data.firstName}</Text>
        <Text variant="subhead" color="muted">
          {pluralise(data.counts.activeApplications, "active application")} · {pluralise(data.counts.upcomingInterviews, "interview")} coming up
        </Text>
      </View>
      {data.firstPendingQuestion ? (
        <Banner
          tone="intelligence"
          icon={MessageCircleQuestionMark}
          title={`${data.firstPendingQuestion.orgName} has a question`}
          body={`“${data.firstPendingQuestion.question}” Answer it in your Inbox.`}
        />
      ) : null}
      {data.freshness.availability.status !== "fresh" ? <Banner tone="warning" title={`Availability: ${data.freshness.availability.label}`} body="Check your weekly availability so employers see current times." /> : null}
    </VStack>
  );
}
