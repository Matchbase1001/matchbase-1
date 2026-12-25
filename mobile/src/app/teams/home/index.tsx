import { router } from "expo-router";
import { useChats } from "@/api/chat";
import { AlertTriangle, Building2, CalendarDays, CheckCheck, Users, ShieldAlert, MessageCircle, CheckSquare } from "lucide-react-native";
import { Linking, View } from "react-native";
import { CLOCK_LABEL, dayIn, timeIn, useTeamsOverview, type TeamsShift } from "@/api/teams";
import { WorkspaceBar } from "@/components/teams/workspace-bar";
import { Badge, Banner, Button, Card, ErrorState, HStack, ListRow, Screen, Section, SkeletonList, Text, VStack } from "@/components/ui";
import { EmployerAreaSwitch, useTeamsWorkspace } from "@/lib/area";
import { hoursLabel } from "@/api/roster";
import { space, useTheme } from "@/theme";

const CLOCK_TONE: Record<string, "positive" | "warning" | "neutral"> = { clocked_in: "positive", on_break: "warning", clocked_out: "neutral", not_started: "neutral" };

export default function TeamsHome() {
  const ws = useTeamsWorkspace();
  const query = useTeamsOverview(ws);
  const chats = useChats();
  const d = query.data;
  return (
    <Screen onRefresh={() => query.refetch()}>
      <VStack gap={space.lg}>
        <EmployerAreaSwitch value="teams" />
        {query.isPending ? <SkeletonList rows={3} /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        {d && !d.workspace ? (
          <Banner icon={Building2} title="Set up your first workspace" body="A workspace is one store or venue. Your roster, staff, clock-in area and timesheets live inside it.">
            <Button label="Create a workspace" onPress={() => router.push("/teams/more/workspace-new")} />
          </Banner>
        ) : null}
        {d?.workspace ? (
          <>
            <WorkspaceBar workspaces={d.workspaces} current={d.workspace.id} />
            <Text variant="title2">{d.workspace.label}</Text>
            {d.late?.length ? (
              <Section title={`Not clocked in · ${d.late.length}`}>
                {d.late.map((l) => (
                  <ListRow
                    key={`${l.employeeId}-${l.startsAt}`}
                    title={l.name}
                    subtitle={`${l.minutesLate} min since their ${new Date(l.startsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: d.workspace!.timezone })} start`}
                    onPress={l.mobile ? () => void Linking.openURL(`tel:${l.mobile!.replace(/\s+/g, "")}`) : () => router.push(`/teams/people/${l.employeeId}`)}
                    accessibilityHint={l.mobile ? "Calls them" : "Opens their profile"}
                  />
                ))}
              </Section>
            ) : null}
            <Section title={`Today · ${d.todayShifts?.length ?? 0} shift${d.todayShifts?.length === 1 ? "" : "s"}`}>
              {d.todayShifts?.length ? (
                d.todayShifts.map((s) => <TodayShift key={s.shiftId} shift={s} tz={d.workspace!.timezone} />)
              ) : (
                <Card>
                  <Text color="muted">No shifts today.</Text>
                </Card>
              )}
            </Section>
            <Section title="This week">
              <ListRow
                title={`${d.week?.shifts ?? 0} shift${d.week?.shifts === 1 ? "" : "s"}`}
                subtitle={
                  [d.week?.drafts ? `${d.week.drafts} not published yet` : null, d.week?.openShifts ? `${d.week.openShifts} still need someone` : null].filter(Boolean).join(" · ") ||
                  "All published and covered"
                }
                icon={CalendarDays}
                onPress={() => router.push("/teams/schedule")}
              />
              <ListRow
                title={`${(d.approvals?.shifts ?? 0) + (d.approvals?.leave ?? 0) + (d.approvals?.timesheets ?? 0)} waiting for you`}
                subtitle={`${d.approvals?.shifts ?? 0} shift${d.approvals?.shifts === 1 ? "" : "s"} · ${d.approvals?.leave ?? 0} leave · ${d.approvals?.timesheets ?? 0} timesheet${d.approvals?.timesheets === 1 ? "" : "s"}`}
                icon={CheckCheck}
                onPress={() => router.push("/teams/approvals")}
              />
              <ListRow
                title={`${d.people?.active ?? 0} active staff`}
                subtitle={d.people?.onboarding ? `${d.people.onboarding} new starters onboarding` : "Your team at this workspace"}
                icon={Users}
                onPress={() => router.push("/teams/people")}
              />
            </Section>
            <Section title="Team">
              <ListRow
                title="Team chat"
                subtitle={chats.data ? `${chats.data.rooms.reduce((t, r) => t + r.unread, 0) || "No"} unread · post announcements` : "Workplace chat, messages and announcements"}
                icon={MessageCircle}
                onPress={() => router.push("/chat")}
              />
              <ListRow title="Checklists" subtitle="Opening, closing and daily duties: who ticked what, when" icon={CheckSquare} onPress={() => router.push("/checklists")} />
            </Section>
            {d.credentials?.length ? (
              <Section title={`Certificates · ${d.credentials.length} need attention`}>
                {d.credentials.slice(0, 8).map((c) => (
                  <ListRow
                    key={`${c.employeeId}-${c.credential}`}
                    title={`${c.name} · ${c.credential}`}
                    subtitle={c.text}
                    icon={ShieldAlert}
                    onPress={() => router.push(`/teams/people/${c.employeeId}`)}
                  />
                ))}
              </Section>
            ) : null}
          </>
        ) : null}
      </VStack>
    </Screen>
  );
}

function TodayShift({ shift, tz }: { shift: TeamsShift; tz: string }) {
  const { colors } = useTheme();
  return (
    <Card>
      <VStack gap={space.xs}>
        <HStack gap={space.sm} style={{ justifyContent: "space-between", alignItems: "center" }}>
          <Text variant="headline">
            {timeIn(shift.startsAt, tz)} – {timeIn(shift.endsAt, tz)}
          </Text>
          {shift.status === "draft" ? <Badge label="Draft" tone="neutral" /> : shift.open ? <Badge label={`${shift.open} open`} tone="warning" icon={AlertTriangle} /> : null}
        </HStack>
        <Text color="muted" variant="footnote">
          {shift.roleTitle} · {dayIn(shift.startsAt, tz)}
        </Text>
        {shift.people.map((p) => (
          <HStack key={p.assignmentId} gap={space.sm} style={{ alignItems: "center" }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.clock === "clocked_in" ? colors.positiveFg : p.clock === "on_break" ? colors.warningFg : colors.border }} />
            <Text style={{ flex: 1 }} numberOfLines={1}>
              {p.name}
            </Text>
            <Badge label={CLOCK_LABEL[p.clock ?? "not_started"] ?? "Not in yet"} tone={CLOCK_TONE[p.clock ?? "not_started"] ?? "neutral"} showIcon={false} />
          </HStack>
        ))}
        <Text variant="footnote" color="muted">
          {hoursLabel(shift.people.reduce((t, p) => t + p.paidMinutes, 0))} paid
        </Text>
      </VStack>
    </Card>
  );
}
