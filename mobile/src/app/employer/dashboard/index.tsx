import type { EmployerDashboard } from "@contracts";
import { router } from "expo-router";
import { EmployerAreaSwitch } from "@/lib/area";
import { Briefcase, CalendarClock, CircleCheck, Clock, FileText, MessageCircleQuestionMark, Star, Users } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { useEmployerDashboard } from "@/api/queries";
import { Kpi, KpiGrid } from "@/components/employer/kpi";
import { Card, DemoBanner, EmptyState, ErrorState, Hero, HeroButton, HeroChip, HStack, ListRow, ProgressRing, Screen, Section, SegmentedControl, SkeletonList, Text, VStack } from "@/components/ui";
import { formatDate, formatDateTime, pluralise } from "@/lib/format";
import { radius, space, useTheme } from "@/theme";

const PERIODS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "Year" },
] as const;

export default function Dashboard() {
  const [days, setDays] = useState<"7" | "30" | "90" | "365">("90");
  const query = useEmployerDashboard(Number(days));
  return (
    <Screen onRefresh={() => query.refetch()}>
      <EmployerAreaSwitch value="hiring" />
      <SegmentedControl accessibilityLabel="Reporting period" value={days} onChange={setDays} segments={[...PERIODS]} />
      {query.isPending ? <SkeletonList rows={3} /> : query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : <Body d={query.data} />}
    </Screen>
  );
}

function Body({ d }: { d: EmployerDashboard }) {
  const t = d.totals;
  return (
    <VStack>
      {d.isDemo ? <DemoBanner body={`${d.orgName} is a demo organisation with seeded data. Figures are illustrative.`} /> : null}
      <Hero>
        <HeroChip label={`${d.orgName} · last ${d.periodDays} days`} />
        <HStack gap={space.lg} style={{ marginTop: space.md, alignItems: "center" }}>
          <ProgressRing value={t.applications ? t.meets / t.applications : 0} label={String(t.meets)} sublabel="meet all" />
          <VStack gap={4} style={{ flex: 1 }}>
            <Text variant="title2" weight="800" style={{ color: "#FFFFFF" }}>
              {t.readyForReview ? `${t.readyForReview} ready for review` : "You're all caught up"}
            </Text>
            <Text variant="footnote" color="heroMuted">
              {pluralise(t.applications, "application")} · {t.shortlisted} shortlisted · {t.upcomingInterviews} interview{t.upcomingInterviews === 1 ? "" : "s"} coming up
            </Text>
          </VStack>
        </HStack>
        <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
          <HeroButton label="Review applicants" solid icon={<Users size={15} color="#04332B" />} onPress={() => router.navigate("/employer/jobs")} />
          <HeroButton label="Interviews" icon={<CalendarClock size={15} color="#FFFFFF" />} onPress={() => router.navigate("/employer/interviews")} />
        </HStack>
      </Hero>
      <KpiGrid>
        <Kpi icon={Briefcase} label="Active jobs" value={String(t.activeJobs)} onPress={() => router.navigate("/employer/jobs")} />
        <Kpi icon={FileText} label={`Applications (${d.periodDays} days)`} value={String(t.applications)} />
        <Kpi icon={CircleCheck} tone="intelligence" label="Meet all essentials" value={String(t.meets)} hint={`${t.insufficient} missing information`} />
        <Kpi icon={Users} label="Ready for review" value={String(t.readyForReview)} hint={`${t.shortlisted} shortlisted`} />
        <Kpi
          icon={MessageCircleQuestionMark}
          tone="warning"
          label="Questions awaiting candidates"
          value={String(t.pendingClarifications)}
          hint={t.clarificationResponseRate !== null ? `${Math.round(t.clarificationResponseRate * 100)}% answered` : undefined}
        />
        <Kpi icon={CalendarClock} label="Upcoming interviews" value={String(t.upcomingInterviews)} onPress={() => router.navigate("/employer/interviews")} />
        <Kpi icon={Clock} label="Average time to first review" value={t.avgHoursToReview !== null ? `${Math.round(t.avgHoursToReview)} h` : "—"} />
        <Kpi icon={Star} tone="intelligence" label="Needs human review" value={String(t.needsReview)} hint={`${t.doesNotMeet} don't meet essentials`} />
      </KpiGrid>

      <Funnel funnel={d.funnel} />

      {d.pendingClarifications.length ? (
        <Section title="Waiting on candidates">
          {d.pendingClarifications.slice(0, 6).map((c) => (
            <ListRow key={c.id} title={c.candidateName} subtitle={`${c.question} · ${c.jobTitle} · due ${formatDate(c.dueAt)}`} icon={MessageCircleQuestionMark} iconTone="intelligence" onPress={() => router.push(`/employer/jobs/application/${c.applicationId}`)} />
          ))}
        </Section>
      ) : null}

      {d.upcomingInterviews.length ? (
        <Section title="Upcoming interviews">
          {d.upcomingInterviews.slice(0, 5).map((i) => (
            <ListRow key={i.id} title={i.candidateName} subtitle={`${formatDateTime(i.scheduledAt, i.timezone)} · ${i.jobTitle}`} icon={CalendarClock} onPress={() => router.push(`/employer/jobs/application/${i.applicationId}`)} />
          ))}
        </Section>
      ) : null}

      <Section title="Open jobs">
        {d.openJobs.length ? (
          d.openJobs.map((j) => <ListRow key={j.id} title={j.title} subtitle={`${pluralise(j.applications, "application")} · ${j.meets} meet essentials · ${j.newLast7d} new this week`} onPress={() => router.push(`/employer/jobs/${j.id}`)} />)
        ) : (
          <EmptyState icon={Briefcase} title="No open jobs" body="Create and publish jobs on the web dashboard." />
        )}
      </Section>
    </VStack>
  );
}

function Funnel({ funnel }: { funnel: EmployerDashboard["funnel"] }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...funnel.map((f) => f.count));
  return (
    <Card>
      <Text variant="headline" accessibilityRole="header">
        Pipeline
      </Text>
      {funnel.map((f) => (
        <View key={f.stage} style={{ gap: 4 }} accessible accessibilityLabel={`${f.label}: ${f.count}`}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text variant="footnote">{f.label}</Text>
            <Text variant="footnote" weight="600">
              {f.count}
            </Text>
          </View>
          <View style={{ height: 8, borderRadius: radius.pill, backgroundColor: colors.neutralBg, overflow: "hidden" }}>
            <View style={{ width: `${(f.count / max) * 100}%`, height: "100%", backgroundColor: colors.primary, borderRadius: radius.pill }} />
          </View>
        </View>
      ))}
      <Text variant="caption" color="muted" style={{ marginTop: space.xs }}>
        Current stage of applications received in this period.
      </Text>
    </Card>
  );
}
