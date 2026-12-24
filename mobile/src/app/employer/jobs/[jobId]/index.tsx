import { ShareJobButton } from "@/components/share-job-button";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { CircleCheck, ExternalLink, FileText, MessageCircleQuestionMark, Star, TriangleAlert, Users } from "lucide-react-native";
import { useEmployerJob } from "@/api/queries";
import { Kpi, KpiGrid } from "@/components/employer/kpi";
import { Badge, Button, Card, ErrorState, ListRow, Screen, Section, SkeletonList, Text, VStack } from "@/components/ui";
import { openWeb } from "@/lib/web";
import { space } from "@/theme";

export default function EmployerJob() {
  const { jobId } = useLocalSearchParams<{ jobId: string }>();
  const query = useEmployerJob(jobId);
  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  if (query.isError) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Screen>
    );
  }
  const j = query.data.job;
  const essentials = j.requirements.filter((r) => r.kind === "essential");
  const preferred = j.requirements.filter((r) => r.kind === "preferred");
  const review = (filter?: string) => router.push(`/employer/jobs/${j.id}/applications${filter ? `?essential=${filter}` : ""}`);

  return (
    <Screen onRefresh={() => query.refetch()}>
      <Stack.Screen options={{ title: j.title }} />
      <VStack gap={4}>
        <Text variant="title2" accessibilityRole="header">
          {j.title}
        </Text>
        <Text variant="subhead" color="muted">
          {[j.department, j.location, j.arrangementLabel, j.employmentTypeLabel].filter(Boolean).join(" · ")}
        </Text>
        <Text variant="subhead" weight="600">
          {j.salaryLabel}
          {j.weeklyHoursLabel ? ` · ${j.weeklyHoursLabel}` : ""}
        </Text>
        {j.status === "open" ? <ShareJobButton title={j.title} url={j.shareUrl} /> : null}
      </VStack>

      <Button label={`Review ${j.applications} applications`} icon={Users} onPress={() => review()} />

      <KpiGrid>
        <Kpi icon={CircleCheck} tone="intelligence" label="Meet all essentials" value={String(j.meets)} onPress={() => review("meets")} />
        <Kpi icon={MessageCircleQuestionMark} tone="warning" label="Missing information" value={String(j.missingInfo)} hint={`${j.pendingClarifications} questions sent`} onPress={() => review("insufficient_info")} />
        <Kpi icon={Star} label="Needs human review" value={String(j.needsReview)} onPress={() => review("needs_review")} />
        <Kpi icon={TriangleAlert} label="Don't meet essentials" value={String(j.doesNotMeet)} hint="Still reviewed by a person" onPress={() => review("does_not_meet")} />
        <Kpi icon={FileText} label="New this week" value={String(j.newLast7d)} />
        <Kpi icon={Users} label="Shortlisted" value={String(j.shortlisted)} />
      </KpiGrid>

      <Section title={`Essential requirements · v${j.requirementsVersion}`} footer="Candidates who don't meet an essential are flagged, never rejected automatically.">
        {essentials.map((r) => (
          <ListRow key={r.id} title={r.label} subtitle={[r.typeLabel, r.rationale].filter(Boolean).join(" · ")} />
        ))}
      </Section>
      {preferred.length ? (
        <Section title="Preferred" footer="Preferred criteria make up the preference percentage, weighted as shown.">
          {preferred.map((r) => (
            <ListRow key={r.id} title={r.label} subtitle={r.typeLabel} accessory={<Badge label={`Weight ${r.weight}`} tone="neutral" showIcon={false} />} />
          ))}
        </Section>
      ) : null}

      <Card>
        <Text variant="headline">About the role</Text>
        <Text variant="subhead">{j.description}</Text>
      </Card>

      <Button label="Edit on the web" variant="secondary" icon={ExternalLink} onPress={() => openWeb(`/employer/jobs/${j.id}`)} />
      <Text variant="footnote" color="muted" style={{ marginTop: -space.sm }}>
        Requirements, questions and job settings are edited on the web dashboard.
      </Text>
    </Screen>
  );
}
