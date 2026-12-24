import { Timer } from "lucide-react-native";
import { dateLabel, hoursLabel, mondayOf } from "@/api/roster";
import { dayIn, timeIn, useMyWork } from "@/api/teams";
import { Badge, Banner, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, VStack } from "@/components/ui";
import { space } from "@/theme";

const STATUS: Record<string, { label: string; tone: "warning" | "positive" | "danger" | "neutral" }> = {
  draft: { label: "Not sent yet", tone: "neutral" },
  submitted: { label: "Waiting for approval", tone: "warning" },
  approved: { label: "Approved", tone: "positive" },
  returned: { label: "Sent back", tone: "danger" },
};

/** Their timesheets by week, with paid hours and approval status. */
export default function WorkHours() {
  const work = useMyWork();
  return (
    <Screen onRefresh={() => work.refetch()}>
      <VStack gap={space.lg}>
        {work.isPending ? <SkeletonList rows={4} /> : null}
        {work.isError ? <ErrorState error={work.error} onRetry={() => work.refetch()} /> : null}
        {work.data?.employments.map((e) => {
          const weeks = new Map<string, typeof e.timesheets>();
          for (const t of e.timesheets) {
            const k = mondayOf(new Date(t.startsAt));
            weeks.set(k, [...(weeks.get(k) ?? []), t]);
          }
          if (!e.timesheets.length) return <Banner key={e.employmentId} icon={Timer} title="No hours yet" body={`Hours from your shifts at ${e.orgName} show here once you've worked them.`} />;
          return [...weeks.entries()].map(([monday, list]) => {
            const total = list.reduce((t, x) => t + x.paidMinutes, 0);
            return (
              <Section key={`${e.employmentId}-${monday}`} title={`Week of ${dateLabel(monday)} · ${hoursLabel(total)}`}>
                {list.map((t) => {
                  const st = STATUS[t.status] ?? { label: t.status, tone: "neutral" as const };
                  return (
                    <Card key={t.timesheetId}>
                      <VStack gap={2}>
                        <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                          <Text variant="headline">{dayIn(t.startsAt, t.timezone)}</Text>
                          <Badge label={st.label} tone={st.tone} />
                        </HStack>
                        <Text color="muted" variant="footnote">
                          {timeIn(t.startsAt, t.timezone)} – {timeIn(t.endsAt, t.timezone)} · {hoursLabel(t.paidMinutes)} paid
                          {t.returnReason && t.status === "returned" ? ` · "${t.returnReason}"` : ""}
                        </Text>
                      </VStack>
                    </Card>
                  );
                })}
              </Section>
            );
          });
        })}
      </VStack>
    </Screen>
  );
}
