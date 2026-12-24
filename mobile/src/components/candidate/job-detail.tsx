import { router, Stack as RouterStack } from "expo-router";
import { Mail } from "lucide-react-native";
import { useCandidateJob } from "@/api/queries";
import { ShareJobButton } from "@/components/share-job-button";
import { TwoWayFitView } from "@/components/candidate/two-way-fit";
import { Badge, Banner, Button, Card, ErrorState, HStack, Screen, SkeletonList, Text, VStack } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { space } from "@/theme";

/** Job detail with two-way fit. `applyHref` keeps the apply flow inside the current tab's stack. */
export function JobDetail({ id, applyHref }: { id: string; applyHref: string }) {
  const query = useCandidateJob(id);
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
  const { job, fit, application, invitation, canApply, closedReason } = query.data;
  return (
    <Screen onRefresh={() => query.refetch()}>
      <RouterStack.Screen options={{ title: job.title }} />
      <ShareJobButton title={job.title} orgName={job.orgName} url={job.shareUrl} variant="plain" />
      <VStack gap={6}>
        <Text variant="title2" accessibilityRole="header">
          {job.title}
        </Text>
        <Text variant="callout" color="muted">
          {job.orgName}
          {job.department ? ` · ${job.department}` : ""}
        </Text>
        <Text variant="subhead" color="muted">
          {job.location} · {job.arrangementLabel} · {job.employmentTypeLabel}
        </Text>
        <Text variant="headline">{job.salaryLabel}</Text>
        <HStack wrap>
          {job.weeklyHoursLabel ? <Badge label={job.weeklyHoursLabel} tone="neutral" showIcon={false} /> : null}
          {job.startDate ? <Badge label={`Starts ${formatDate(job.startDate)}`} tone="neutral" showIcon={false} /> : null}
          {job.deadline ? <Badge label={`Apply by ${formatDate(job.deadline)}`} tone="warning" /> : null}
        </HStack>
      </VStack>

      {application ? (
        <Card>
          <Text variant="headline">Your application</Text>
          <Badge label={application.status.label} tone={application.status.tone} />
          <Text variant="footnote" color="muted">
            Applied {formatDate(application.appliedAt)}. {application.status.hint}
          </Text>
        </Card>
      ) : null}

      {invitation && invitation.status === "pending" && !application ? (
        <Banner tone="primary" icon={Mail} title={`${job.orgName} invited you to apply`} body={`${invitation.message}\n\nAccepting means applying with your profile below.`} />
      ) : null}

      {canApply ? (
        <Button label={invitation?.status === "pending" ? "Accept and apply" : "Apply with my profile"} onPress={() => router.push(applyHref as never)} accessibilityHint="Reviews the employer's questions before sending" />
      ) : closedReason && !application ? (
        <Banner tone="neutral" title="Applications closed" body={closedReason} />
      ) : null}

      <TwoWayFitView fit={fit} />

      <Card>
        <Text variant="headline" accessibilityRole="header">
          About the role
        </Text>
        <Text variant="body">{job.description}</Text>
        {job.responsibilities.length ? (
          <VStack gap={space.xs}>
            <Text variant="subhead" weight="600">
              What you&apos;ll do
            </Text>
            {job.responsibilities.map((r, i) => (
              <Text key={i} variant="subhead">
                • {r}
              </Text>
            ))}
          </VStack>
        ) : null}
      </Card>
    </Screen>
  );
}
