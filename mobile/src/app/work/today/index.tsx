import { router } from "expo-router";
import { useState } from "react";
import { Pressable } from "react-native";
import { CalendarDays, ShieldAlert, Megaphone, MessageCircle, CheckSquare } from "lucide-react-native";
import { ClockContent } from "@/app/candidate/clock";
import { useClockStatus } from "@/api/clock";
import { hoursLabel, useMyShifts } from "@/api/roster";
import { useMyWork } from "@/api/teams";
import { useChats } from "@/api/chat";
import { openWeb } from "@/lib/web";
import { Badge, Banner, Button, Card, ListRow, HStack, Screen, Section, Text, VStack } from "@/components/ui";
import { CandidateAreaSwitch } from "@/lib/area";
import { space } from "@/theme";
import { locale, t } from "@/lib/i18n";

/** Today: clock in and out at the store (GPS checked), and the next shifts. */
export default function Today() {
  const clock = useClockStatus();
  const shifts = useMyShifts();
  const work = useMyWork();
  const chats = useChats();
  const week = work.data?.employments.map((e) => e.hours?.[1]).find(Boolean);
  const pay = work.data?.employments.map((e) => e.pay?.[0]).find(Boolean);
  const prep = work.data?.employments.map((e) => e.beforeFirstShift).find((b) => b && (b.tasks.length || b.payrollMissing));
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
              body={t("Renew it and upload the new one in your profile so you can keep being rostered.")}
            />
          ))}
        {prep ? (
          <Card>
            <VStack gap={space.sm}>
              <Text variant="headline">{t("Before your first shift")}</Text>
              {prep.firstShift ? (
                <Text
                  variant="footnote"
                  color="muted"
                >{`${t("First shift")}: ${new Date(prep.firstShift.startsAt).toLocaleString(locale(), { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: prep.firstShift.timezone })}${prep.firstShift.workplaceLabel ? ` · ${prep.firstShift.workplaceLabel}` : ""}`}</Text>
              ) : null}
              {prep.tasks.map((task) => (
                <Text
                  key={task.kind}
                  variant="footnote"
                >{`${task.status === "needs_changes" ? "⚠️" : task.status === "submitted" ? "⏳" : "○"} ${task.label}${task.status === "submitted" ? ` (${t("sent, waiting for review")})` : task.status === "needs_changes" ? ` (${t("please update")})` : ""}`}</Text>
              ))}
              {prep.payrollMissing ? <Text variant="footnote">{t("○ Tax, bank and super: your employer sends a Xero invite to set these up securely. Check your email.")}</Text> : null}
              <Button label={t("My offer and contract")} size="small" variant="secondary" onPress={() => router.push("/offers")} />
              {prep.tasks.some((task) => task.status !== "submitted") ? <Button label={t("Complete my onboarding")} size="small" onPress={() => void openWeb("/candidate/employee?view=employment")} /> : null}
            </VStack>
          </Card>
        ) : null}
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
                  <Text color="muted" variant="footnote">{t("This week rostered")}</Text>
                  <Text variant="title3">{hoursLabel(week.plannedMinutes)}</Text>
                </VStack>
                <VStack gap={2} style={{ flex: 1 }}>
                  <Text color="muted" variant="footnote">{t("Worked so far")}</Text>
                  <Text variant="title3">{hoursLabel(week.workedMinutes)}</Text>
                </VStack>
              </HStack>
              {pay && pay.grossCents > 0 ? (
                <Text
                  variant="footnote"
                  color="muted"
                >{t("About ${gross} before tax this week, plus ${superAmt} super. An estimate from your roster and award rates.", { gross: Math.round(pay.grossCents / 100).toLocaleString(locale()), superAmt: Math.round(pay.superCents / 100).toLocaleString(locale()) })}</Text>
              ) : null}
            </Card>
          </Pressable>
        ) : null}
        {chats.data?.announcements[0] ? (
          <Pressable accessibilityRole="button" onPress={() => router.push(`/chat/${chats.data!.announcements[0]!.conversationId}`)}>
            <Banner icon={Megaphone} title={`${t("Announcement")} · ${chats.data.announcements[0].by}`} body={chats.data.announcements[0].body} />
          </Pressable>
        ) : null}
        <ListRow title={t("Today's checklists")} subtitle={t("Tick off opening and closing duties")} icon={CheckSquare} onPress={() => router.push("/checklists")} />
        <ListRow
          title={t("Team chat")}
          subtitle={chats.data ? t("{n} unread messages", { n: chats.data.rooms.reduce((sum, r) => sum + r.unread, 0) }) : t("Message your team and managers")}
          icon={MessageCircle}
          onPress={() => router.push("/chat")}
        />
        <Section title={t("Next shifts")}>
          {next.length ? (
            next.map((s) => {
              const day = new Date(s.startsAt).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "short", timeZone: s.timezone });
              const hm = (iso: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: s.timezone });
              return (
                <Card key={s.assignmentId}>
                  <VStack gap={2}>
                    <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
                      <Text variant="headline">{day}</Text>
                      {s.status === "proposed" ? <Badge label={t("Accept it")} tone="warning" /> : null}
                    </HStack>
                    <Text variant="title3">
                      {hm(s.startsAt)} – {hm(s.endsAt)}
                    </Text>
                    <Text color="muted" variant="footnote">
                      {s.workplaceLabel} · {hoursLabel(s.paidMinutes)} paid{s.unpaidBreakMinutes ? ` · ${s.unpaidBreakMinutes} min unpaid break` : ""}
                    </Text>
                  </VStack>
                </Card>
              );
            })
          ) : (
            <Text color="muted">{t("No upcoming shifts.")}</Text>
          )}
          <Button label={t("Full schedule")} variant="plain" icon={CalendarDays} onPress={() => router.navigate("/work/schedule")} />
        </Section>
      </VStack>
    </Screen>
  );
}
