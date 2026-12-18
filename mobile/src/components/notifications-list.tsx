import type { NotificationItem, NotificationLink } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Bell, CheckCheck } from "lucide-react-native";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useNotifications } from "@/api/queries";
import { Banner, Button, EmptyState, ErrorState, SkeletonList, Text, useRefresh, useToast } from "@/components/ui";
import { relativeTime } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

function hrefFor(link: NotificationLink | null): string | null {
  if (!link) return null;
  switch (link.screen) {
    case "employer.application":
      return `/employer/jobs/application/${link.id}`;
    case "employer.interviews":
      return "/employer/interviews";
    case "candidate.inbox":
      return "/candidate/inbox";
    case "candidate.applications":
      return "/candidate/applications";
  }
}

/** In-app notifications only. The app never claims a push, email or calendar invite was sent. */
export function NotificationsList() {
  const { colors } = useTheme();
  const query = useNotifications();
  const queryClient = useQueryClient();
  const toast = useToast();
  const refresh = useRefresh(() => query.refetch());

  const markRead = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${encodeURIComponent(id)}/read`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.notifications }),
  });
  const markAll = useMutation({
    mutationFn: () => api.post("/notifications/read-all"),
    onSuccess: () => toast.success("All notifications marked as read."),
    onError: (err) => toast.error(errorMessage(err)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.notifications }),
  });

  function open(n: NotificationItem) {
    haptic.tap();
    if (!n.read) markRead.mutate(n.id);
    const href = hrefFor(n.link);
    if (href) router.push(href as never);
  }

  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: space.xxl * 2 }}
      data={query.data?.items ?? []}
      keyExtractor={(n) => n.id}
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} />}
      ListHeaderComponent={
        query.data ? (
          <View style={{ gap: space.md, marginBottom: space.sm }}>
            <Banner tone="neutral" icon={Bell} body={query.data.channelNote} />
            {query.data.unread ? <Button label={`Mark all ${query.data.unread} as read`} icon={CheckCheck} variant="secondary" size="small" fullWidth={false} loading={markAll.isPending} onPress={() => markAll.mutate()} /> : null}
          </View>
        ) : null
      }
      renderItem={({ item: n }) => (
        <Pressable
          onPress={() => open(n)}
          accessibilityRole="button"
          accessibilityLabel={`${n.read ? "" : "Unread. "}${n.title}. ${n.body}. ${relativeTime(n.createdAt)}`}
          style={({ pressed }) => [styles.item, { backgroundColor: pressed ? colors.surfaceSubtle : colors.surface, borderColor: colors.border }]}
        >
          <View style={[styles.dot, { backgroundColor: n.read ? "transparent" : colors.primary }]} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text variant="subhead" weight={n.read ? "500" : "700"}>
              {n.title}
            </Text>
            <Text variant="footnote" color="muted">
              {n.body}
            </Text>
            <Text variant="caption" color="muted">
              {relativeTime(n.createdAt)}
              {n.read ? "" : " · Unread"}
            </Text>
          </View>
        </Pressable>
      )}
      ListEmptyComponent={
        query.isPending ? <SkeletonList rows={5} /> : query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : <EmptyState icon={Bell} title="You're all caught up" body="Updates about your activity will appear here." />
      }
    />
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: "row", gap: space.md, padding: space.lg, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 7 },
});
