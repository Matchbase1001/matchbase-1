import { router } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { CalendarDays, ShieldAlert, Megaphone, MessageCircle, CheckSquare } from "lucide-react-native";
import { ClockContent } from "@/app/candidate/clock";
import { useClockStatus } from "@/api/clock";
import { hoursLabel, useMyShifts } from "@/api/roster";
import { useMyWork } from "@/api/teams";
import { useChats } from "@/api/chat";
import { Badge, Banner, Button, Card, ListRow, HStack, Screen, Section, Text, VStack } from "@/components/ui";
import { CandidateAreaSwitch } from "@/lib/area";
import { space } from "@/theme";

/** Today: clock in and out at the store (GPS checked), and the next shifts. */
export default function Today() {
  const clock = useClockStatus();
  const shifts = useMyShifts();
  const work = useMyWork();
  const chats = useChats();
  const week = work.data?.employments.map((e) => e.hours?.[1]).find(Boolean);
  const pay = work.data?.employments.map((e) => e.pay?.[0]).find(Boolean);
  const [now] = useState(() => Date.now());
  const next = (shifts.data?.shifts ?? []).filter((s) => new Date(s.endsAt).getTime() > now).slice(0, 3);
  return (
    <Screen onRefresh={() => Promise.all([clock.refetch(), shifts.refetch(), work.refetch()])}>
      <VStack gap={space.lg}>
        <CandidateAreaSwitch value="work" />
        {work.data?.employments
          .flatMap((e) => e.credentials ?? [])
          .map((c) => (
            <Banner
              key={`${c.credential}-${c.expiresOn}`}
              icon={ShieldAlert}
              title={`${c.credential} ${c.text}`}
              body="Renew it and upload the new one in your profile so you can keep being rostered."
            />
          ))}
        <ClockContent />
        {week ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/work/hours")}
            accessibilityLabel={`This week: ${hoursLabel(week.plannedMinutes)} rostered, ${hoursLabel(week.workedMinutes)} worked. Open hours.`}
          >
            <Card>
              <HStack gap={space.lg}>
                <VStack gap={2} style={{ flex: 1 }}>
                  <Text color="muted" variant="footnote">
                    This week rostered
                  </Text>
                  <Text variant="title3">{hoursLabel(week.plannedMinutes)}</Text>
                </VStack>
                <VStack gap={2} style={{ flex: 1 }}>
                  <Text color="muted" variant="footnote">
                    Worked so far
                  </Text>
                  <Text variant="title3">{hoursLabel(week.workedMinutes)}</Text>
                </VStack>
              </HStack>
              {pay && pay.grossCents > 0 ? (
                <Text variant="footnote" color="muted">{`About $${Math.round(pay.grossCents / 100).toLocaleString("en-AU")} before tax this week, plus $${Math.round(pay.superCents / 100).toLocaleString("en-AU")} super. An estimate from your roster and award rates.`}</Text>
              ) : null}
            </Card>
          </Pressable>
        ) : null}
        {chats.data?.announcements[0] ? (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/chat/${chats.data!.announcements[0]!.conversationId}`)}>
            <Banner icon={Megaphone} title={`Announcement · ${chats.data.announcements[0].by}`} body={chats.data.announcements[0].body} />
          </Pressable>
        ) : null}
        <ListRow title="Today's checklists" subtitle="Tick off opening and closing duties" icon={CheckSquare} onPress={() => router.push("/checklists")} />
        <ListRow
          title="Team chat"
          subtitle={chats.data ? `${chats.data.rooms.reduce((t, r) => t + r.unread, 0) || "No"} unread messages` : "Message your team and managers"}
          icon={MessageCircle}
          onPress={() => router.push("/chat")}
        />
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
