import type { CandidateApplication } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { CalendarClock, FileText, MessageCircleQuestionMark } from "lucide-react-native";
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useMyOffers } from "@/api/offers";
import { keys, useCandidateApplications } from "@/api/queries";
import { Badge, Button, EmptyState, ErrorState, HStack, SkeletonList, Text, useRefresh, useToast } from "@/components/ui";
import { formatDate, formatDateTime, pluralise } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

export default function Applications() {
  const { colors } = useTheme();
  const query = useCandidateApplications();
  const offers = useMyOffers();
  const refresh = useRefresh(() => Promise.all([query.refetch(), offers.refetch()]));
  return (
    <FlatList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl * 2 }}
      data={query.data?.items ?? []}
      keyExtractor={(a) => a.id}
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.muted} />}
      renderItem={({ item }) => <ApplicationCard app={item} />}
      ListHeaderComponent={
        offers.data?.offers.some((o) => o.status === "issued" || o.contract?.status === "issued") ? (
          <Button label="🎉 You have a job offer: view and sign" onPress={() => router.push("/offers")} />
        ) : null
      }
      ListEmptyComponent={
        query.isPending ? (
          <SkeletonList />
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : (
          <EmptyState icon={FileText} title="No applications yet" body="Roles you apply for appear here with their status." actionLabel="Discover roles" onAction={() => router.navigate("/candidate/discover")} />
        )
      }
    />
  );
}

function ApplicationCard({ app }: { app: CandidateApplication }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const withdraw = useMutation({
    mutationFn: () => api.post(`/candidate/applications/${encodeURIComponent(app.id)}/withdraw`),
    onSuccess: () => {
      toast.success("Application withdrawn.");
      return queryClient.invalidateQueries({ queryKey: keys.candidate.all });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const confirmWithdraw = () => {
    haptic.warning();
    Alert.alert("Withdraw application?", `${app.orgName} will see that you withdrew from ${app.jobTitle}. This can't be undone.`, [
      { text: "Keep application", style: "cancel" },
      { text: "Withdraw", style: "destructive", onPress: () => withdraw.mutate() },
    ]);
  };
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Pressable
        onPress={() => {
          haptic.tap();
          router.push(`/candidate/applications/job/${app.jobId}`);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${app.jobTitle} at ${app.orgName}. Status: ${app.status.label}. ${app.status.hint}`}
        style={{ gap: space.sm }}
      >
        <View style={{ gap: 2 }}>
          <Text variant="headline">{app.jobTitle}</Text>
          <Text variant="subhead" color="muted">
            {app.orgName} · {app.location}
          </Text>
        </View>
        <Badge label={app.status.label} tone={app.status.tone} />
        <Text variant="footnote" color="muted">
          {app.status.hint}
        </Text>
        {app.pendingQuestions ? (
          <HStack gap={6}>
            <MessageCircleQuestionMark size={15} color={colors.intelligence} />
            <Text variant="footnote" color="intelligenceText" weight="600">
              {pluralise(app.pendingQuestions, "question")} waiting in your Inbox
            </Text>
          </HStack>
        ) : null}
        {app.nextInterview ? (
          <HStack gap={6}>
            <CalendarClock size={15} color={colors.primary} />
            <Text variant="footnote" weight="600">
              Interview {formatDateTime(app.nextInterview.scheduledAt, app.nextInterview.timezone)} · {app.nextInterview.statusLabel}
            </Text>
          </HStack>
        ) : null}
        <Text variant="caption" color="muted">
          Applied {formatDate(app.appliedAt)} · Updated {formatDate(app.updatedAt)}
        </Text>
      </Pressable>
      {app.canWithdraw ? <Button label="Withdraw" variant="destructive" size="small" fullWidth={false} loading={withdraw.isPending} onPress={confirmWithdraw} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, padding: space.lg, gap: space.md },
});
