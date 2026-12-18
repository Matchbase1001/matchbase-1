import type { EmployerInterviewItem } from "@contracts";
import { router } from "expo-router";
import { CalendarClock } from "lucide-react-native";
import { useState } from "react";
import { useEmployerInterviews } from "@/api/queries";
import { Badge, Banner, EmptyState, ErrorState, ListRow, Screen, Section, SegmentedControl, SkeletonList } from "@/components/ui";
import { formatDateTime } from "@/lib/format";

type Tab = "upcoming" | "attention" | "past";

const TONE = { confirmed: "positive", proposed: "primary", reschedule_requested: "warning", completed: "neutral", cancelled: "neutral" } as const;

export default function EmployerInterviews() {
  const query = useEmployerInterviews();
  const [tab, setTab] = useState<Tab>("upcoming");
  const data = query.data;
  const list: EmployerInterviewItem[] = data ? data[tab] : [];
  return (
    <Screen onRefresh={() => query.refetch()}>
      <SegmentedControl
        accessibilityLabel="Interview lists"
        value={tab}
        onChange={setTab}
        segments={[
          { value: "upcoming", label: "Upcoming", count: data?.upcoming.length },
          { value: "attention", label: "Needs action", count: data?.attention.length },
          { value: "past", label: "Past", count: data?.past.length },
        ]}
      />
      {data ? <Banner tone="neutral" icon={CalendarClock} body={data.calendarNote} /> : null}
      {query.isPending ? (
        <SkeletonList rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={tab === "attention" ? "Nothing needs action" : tab === "past" ? "No past interviews" : "No upcoming interviews"}
          body={tab === "upcoming" ? "Propose an interview from a candidate's page." : undefined}
          actionLabel={tab === "upcoming" ? "Go to jobs" : undefined}
          onAction={() => router.navigate("/employer/jobs")}
        />
      ) : (
        <Section>
          {list.map((i) => (
            <ListRow key={i.id} title={i.candidateName} subtitle={`${formatDateTime(i.scheduledAt, i.timezone)} · ${i.jobTitle} · ${i.formatLabel}, ${i.durationMinutes} min`} onPress={() => router.push(`/employer/jobs/application/${i.applicationId}`)}>
              <Badge label={i.statusLabel} tone={TONE[i.status]} />
            </ListRow>
          ))}
        </Section>
      )}
    </Screen>
  );
}
