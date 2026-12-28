import { router } from "expo-router";
import { Bell, ExternalLink, Pencil, ShieldCheck } from "lucide-react-native";
import { View } from "react-native";
import { useNotifications, useProfile } from "@/api/queries";
import { AccountRows } from "@/components/account-rows";
import { ResumeCard } from "@/components/candidate/resume-card";
import { Badge, Card, DemoBanner, ErrorState, HStack, ListRow, Screen, Section, SkeletonList, Text, VStack } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { openWeb } from "@/lib/web";
import { space } from "@/theme";

export default function Profile() {
  const query = useProfile();
  const notifications = useNotifications();
  const p = query.data;
  return (
    <Screen onRefresh={() => Promise.all([query.refetch(), notifications.refetch()])}>
      {query.isPending ? (
        <SkeletonList rows={2} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <>
          {p!.isDemo ? <DemoBanner /> : null}
          <Card>
            <View style={{ gap: 2 }}>
              <Text variant="title3" accessibilityRole="header">
                {p!.preferredName || p!.fullName}
              </Text>
              <Text variant="subhead" color="muted">
                {p!.headline || "Add a headline"}
              </Text>
              <Text variant="footnote" color="muted">
                {p!.locationLabel} · {p!.yearsExperience} years experience
              </Text>
            </View>
            <Badge label={p!.searchStatusLabel} tone={p!.searchStatus === "actively_looking" ? "positive" : "neutral"} />
            {p!.skills.length ? (
              <HStack wrap gap={6}>
                {p!.skills.slice(0, 12).map((s) => (
                  <Badge key={s} label={s} tone="neutral" showIcon={false} />
                ))}
              </HStack>
            ) : null}
            <Text variant="caption" color="muted">
              Profile updated {formatDate(p!.profileUpdatedAt)}
            </Text>
          </Card>

          {p!.qualifications.length ? (
            <Section title="Qualifications">
              {p!.qualifications.map((q, i) => (
                <ListRow key={i} title={q.name} subtitle={`${q.sourceLabel}${q.expiresAt ? ` · Expires ${formatDate(q.expiresAt)}` : ""}`} />
              ))}
            </Section>
          ) : null}
          {p!.experience.length ? (
            <Section title="Experience">
              {p!.experience.map((e, i) => (
                <ListRow key={i} title={e.title} subtitle={`${e.employer} · ${formatDate(e.startDate)} – ${e.endDate ? formatDate(e.endDate) : "now"}`} />
              ))}
            </Section>
          ) : null}
        </>
      )}

      {p ? (
        <Card>
          <ResumeCard saved={p.resume ?? null} />
        </Card>
      ) : null}

      <Section>
        <ListRow title="Edit profile basics" icon={Pencil} onPress={() => router.push("/candidate/profile/edit")} />
        <ListRow title="Privacy & consent" subtitle="Marketplace visibility, consent history" icon={ShieldCheck} iconTone="intelligence" onPress={() => router.push("/candidate/profile/privacy")} />
        <ListRow title="Notifications" value={notifications.data?.unread ? `${notifications.data.unread} unread` : undefined} icon={Bell} onPress={() => router.push("/candidate/profile/notifications")} />
        <ListRow title="Full profile on the web" subtitle="Experience, documents and preferences" icon={ExternalLink} iconTone="muted" onPress={() => openWeb("/candidate/profile")} />
      </Section>

      <VStack gap={space.lg}>
        <AccountRows />
      </VStack>
    </Screen>
  );
}
