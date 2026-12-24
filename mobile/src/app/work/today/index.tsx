import { router } from "expo-router";
import { useState } from "react";
import { CalendarDays } from "lucide-react-native";
import { ClockContent } from "@/app/candidate/clock";
import { useClockStatus } from "@/api/clock";
import { hoursLabel, useMyShifts } from "@/api/roster";
import { Badge, Button, Card, HStack, Screen, Section, Text, VStack } from "@/components/ui";
import { CandidateAreaSwitch } from "@/lib/area";
import { space } from "@/theme";

/** Today: clock in and out at the store (GPS checked), and the next shifts. */
export default function Today() {
  const clock = useClockStatus();
  const shifts = useMyShifts();
  const [now] = useState(() => Date.now());
  const next = (shifts.data?.shifts ?? []).filter((s) => new Date(s.endsAt).getTime() > now).slice(0, 3);
  return (
    <Screen onRefresh={() => Promise.all([clock.refetch(), shifts.refetch()])}>
      <VStack gap={space.lg}>
        <CandidateAreaSwitch value="work" />
        <ClockContent />
        <Section title="Next shifts">
          {next.length ? (
            next.map((s) => {
              const day = new Date(s.startsAt).toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "short", timeZone: s.timezone });
              const t = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: s.timezone });
              return (
                <Card key={s.assignmentId}>
                  <VStack gap={2}>
                    <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                      <Text variant="headline">{day}</Text>
                      {s.status === "proposed" ? <Badge label="Accept it" tone="warning" /> : null}
                    </HStack>
                    <Text variant="title3">
                      {t(s.startsAt)} – {t(s.endsAt)}
                    </Text>
                    <Text color="muted" variant="footnote">
                      {s.workplaceLabel} · {hoursLabel(s.paidMinutes)} paid{s.unpaidBreakMinutes ? ` · ${s.unpaidBreakMinutes} min unpaid break` : ""}
                    </Text>
                  </VStack>
                </Card>
              );
            })
          ) : (
            <Text color="muted">No upcoming shifts.</Text>
          )}
          <Button label="Full schedule" variant="plain" icon={CalendarDays} onPress={() => router.navigate("/work/schedule")} />
        </Section>
      </VStack>
    </Screen>
  );
}
