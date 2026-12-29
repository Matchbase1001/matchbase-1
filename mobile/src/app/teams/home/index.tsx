import { router } from "expo-router";
import { useChats } from "@/api/chat";
import { AlertTriangle, Building2, Megaphone, CalendarDays, CheckCheck, CheckSquare, MessageCircle, Phone, ShieldAlert, Users } from "lucide-react-native";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CLOCK_LABEL, dayIn, timeIn, useTeamsOverview, type TeamsOverview, type TeamsShift } from "@/api/teams";
import { WorkspaceBar } from "@/components/teams/workspace-bar";
import { ClockLogCard } from "@/components/teams/clock-log";
import { Avatar, Banner, Button, Card, ErrorState, Hero, HeroButton, HeroChip, HStack, ProgressRing, Screen, Skeleton, SkeletonScreen, Text, Tile, TileRow, VStack } from "@/components/ui";
import { useAuth } from "@/auth/auth-provider";
import { EmployerAreaSwitch, useTeamsWorkspace } from "@/lib/area";
import { hoursLabel } from "@/api/roster";
import { elevation, radius, space, useTheme } from "@/theme";

const CLOCK_TONE: Record<string, "positive" | "warning" | "neutral"> = { clocked_in: "positive", on_break: "warning", clocked_out: "neutral", not_started: "neutral" };

export default function TeamsHome() {
  const insets = useSafeAreaInsets();
  const { state } = useAuth();
  const ws = useTeamsWorkspace();
  const query = useTeamsOverview(ws);
  const chats = useChats();
  const d = query.data;
  const name = state.status === "signedIn" ? state.me.user.name : "";
  const unread = chats.data?.rooms.reduce((t, r) => t + r.unread, 0) ?? 0;
  return (
    <Screen
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ paddingTop: insets.top + space.md }}
      onRefresh={() => Promise.all([query.refetch(), chats.refetch()])}
    >
      <VStack gap={space.lg}>
        <HStack style={{ justifyContent: "space-between" }}>
          <VStack gap={2} style={{ flex: 1 }}>
            <Text variant="footnote" color="muted" weight="600">
              {new Date().toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long" })}
            </Text>
            <Text variant="title1" weight="800" accessibilityRole="header" numberOfLines={1} style={{ letterSpacing: -0.4 }}>
              {d?.workspace?.label ?? "Teams"}
            </Text>
          </VStack>
          <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={() => router.navigate("/teams/more")} hitSlop={6}>
            <Avatar name={name || "?"} size={44} tone="intelligence" />
          </Pressable>
        </HStack>

        <EmployerAreaSwitch value="teams" />

        {query.isPending ? <TeamsSkeleton /> : null}
        {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
        {d && !d.workspace ? (
          <Banner icon={Building2} title="Set up your first workspace" body="A workspace is one store or venue. Your roster, staff, clock-in area and timesheets live inside it.">
            <Button label="Create a workspace" onPress={() => router.push("/teams/more/workspace-new")} />
          </Banner>
        ) : null}

        {d?.workspace ? (
          <>
            {d.workspaces.length > 1 ? <WorkspaceBar workspaces={d.workspaces} current={d.workspace.id} /> : null}
            <TodayHero d={d} />

            {d.late?.length ? (
              <Card padded={false}>
                <View style={[styles.lateHead, { backgroundColor: "#FDEBEC" }]}>
                  <AlertTriangle size={16} color="#B42318" />
                  <Text variant="subhead" weight="800" style={{ color: "#B42318" }}>
                    {d.late.length} not clocked in
                  </Text>
                </View>
                {d.late.map((l, i) => (
                  <LateRow key={`${l.employeeId}-${l.startsAt}`} late={l} tz={d.workspace!.timezone} first={i === 0} />
                ))}
              </Card>
            ) : null}

            <ClockLogCard entries={d.clockLog ?? []} tz={d.workspace.timezone} />

            <TileRow>
              <Tile
                icon={CheckCheck}
                label="Waiting for you"
                value={String((d.approvals?.shifts ?? 0) + (d.approvals?.leave ?? 0) + (d.approvals?.timesheets ?? 0) + (d.approvals?.fixes ?? 0))}
                hint={`${d.approvals?.timesheets ?? 0} timesheets · ${d.approvals?.leave ?? 0} leave · ${d.approvals?.shifts ?? 0} shifts${d.approvals?.fixes ? ` · ${d.approvals.fixes} hour fixes` : ""}`}
                tone="warning"
                onPress={() => router.push("/teams/approvals")}
              />
              <Tile
                icon={CalendarDays}
                label="This week"
                value={String(d.week?.shifts ?? 0)}
                suffix=" shifts"
                hint={[d.week?.drafts ? `${d.week.drafts} not published` : null, d.week?.openShifts ? `${d.week.openShifts} need someone` : null].filter(Boolean).join(" · ") || "All published and covered"}
                hintTone={d.week?.drafts || d.week?.openShifts ? "warning" : "positive"}
                onPress={() => router.push("/teams/schedule")}
              />
              <Tile
                icon={Users}
                label="Team"
                value={String(d.people?.active ?? 0)}
                suffix=" active"
                hint={d.people?.onboarding ? `${d.people.onboarding} onboarding` : "Your staff here"}
                tone="intelligence"
                onPress={() => router.push("/teams/people")}
              />
              <Tile
                icon={MessageCircle}
                label="Team chat"
                value={unread ? String(unread) : undefined}
                suffix={unread ? " unread" : undefined}
                hint={unread ? "Tap to catch up" : "Messages and announcements"}
                hintTone={unread ? "primary" : "muted"}
                onPress={() => router.push("/chat")}
              />
            </TileRow>

            <VStack gap={space.sm}>
              <HStack style={{ justifyContent: "space-between", paddingHorizontal: space.xs }}>
                <Text variant="title3" weight="800" accessibilityRole="header">
                  Today&apos;s shifts
                </Text>
                <Pressable accessibilityRole="link" onPress={() => router.navigate("/teams/schedule")} hitSlop={10}>
                  <Text variant="subhead" color="primary" weight="700">
                    Roster
                  </Text>
                </Pressable>
              </HStack>
              {d.todayShifts?.length ? (
                d.todayShifts.map((s) => <TodayShift key={s.shiftId} shift={s} tz={d.workspace!.timezone} />)
              ) : (
                <Card>
                  <HStack gap={space.md}>
                    <CalendarDays size={20} color="#5F6E84" />
                    <Text color="muted" style={{ flex: 1 }}>
                      No shifts today.
                    </Text>
                  </HStack>
                </Card>
              )}
            </VStack>

            <Tile label="Checklists" hint="Opening, closing and daily duties: who ticked what, when" icon={CheckSquare} tone="intelligence" onPress={() => router.push("/checklists")} />

            {d.credentials?.length ? (
              <VStack gap={space.sm}>
                <Text variant="title3" weight="800" accessibilityRole="header" style={{ paddingHorizontal: space.xs }}>
                  Certificates · {d.credentials.length} need attention
                </Text>
                <Card padded={false}>
                  {d.credentials.slice(0, 8).map((c, i) => (
                    <PersonRow
                      key={`${c.employeeId}-${c.credential}`}
                      name={c.name}
                      title={`${c.name} · ${c.credential}`}
                      subtitle={c.text}
                      tone={c.expired ? "danger" : "warning"}
                      icon={<ShieldAlert size={18} color={c.expired ? "#B42318" : "#B45309"} />}
                      first={i === 0}
                      onPress={() => router.push(`/teams/people/${c.employeeId}`)}
                    />
                  ))}
                </Card>
              </VStack>
            ) : null}
          </>
        ) : null}
      </VStack>
    </Screen>
  );
}

function TodayHero({ d }: { d: TeamsOverview }) {
  const { colors } = useTheme();
  const people = (d.todayShifts ?? []).flatMap((s) => s.people);
  const rostered = new Set(people.map((p) => p.name)).size;
  const onNow = people.filter((p) => p.clock === "clocked_in" || p.clock === "on_break").length;
  const onBreak = people.filter((p) => p.clock === "on_break").length;
  const open = (d.todayShifts ?? []).reduce((t, s) => t + (s.open ?? 0), 0);
  const late = d.late?.length ?? 0;
  const paid = people.reduce((t, p) => t + p.paidMinutes, 0);
  const approvals = (d.approvals?.shifts ?? 0) + (d.approvals?.leave ?? 0) + (d.approvals?.timesheets ?? 0) + (d.approvals?.fixes ?? 0);
  return (
    <Hero>
      <HeroChip label={late ? `${late} late · check in with them` : rostered ? "Today · everyone accounted for" : "Today"} dot={late ? "#FBBF24" : rostered ? colors.mint : undefined} />
      <HStack gap={space.lg} style={{ marginTop: space.md, alignItems: "center" }}>
        <ProgressRing value={rostered ? onNow / rostered : 0} label={`${onNow}/${rostered}`} sublabel="on shift" />
        <VStack gap={4} style={{ flex: 1 }}>
          <Text variant="title2" weight="800" style={{ color: "#FFFFFF" }}>
            {onNow ? `${onNow} working now` : rostered ? "No one in yet" : "No one rostered"}
          </Text>
          <Text variant="footnote" color="heroMuted">
            {rostered} rostered today · {hoursLabel(paid)} paid
            {onBreak ? ` · ${onBreak} on break` : ""}
          </Text>
          {open ? (
            <Text variant="footnote" weight="700" style={{ color: "#FBBF24" }}>
              {open} open spot{open === 1 ? "" : "s"} to fill
            </Text>
          ) : null}
        </VStack>
      </HStack>
      <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
        <HeroButton label="Roster" solid icon={<CalendarDays size={15} color="#04332B" />} onPress={() => router.navigate("/teams/schedule")} />
        <HeroButton label={approvals ? `Approve ${approvals}` : "Approvals"} icon={<CheckCheck size={15} color="#FFFFFF" />} onPress={() => router.navigate("/teams/approvals")} />
        <HeroButton label="Announce" icon={<MessageCircle size={15} color="#FFFFFF" />} onPress={() => router.push("/chat/announce")} />
        <HeroButton label="Board" icon={<Megaphone size={15} color="#FFFFFF" />} onPress={() => router.push("/chat/board")} />
      </HStack>
    </Hero>
  );
}

function LateRow({ late: l, tz, first }: { late: NonNullable<TeamsOverview["late"]>[number]; tz: string; first: boolean }) {
  const start = new Date(l.startsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });
  return (
    <PersonRow
      name={l.name}
      title={l.name}
      subtitle={`${l.minutesLate} min since their ${start} start`}
      tone="danger"
      first={first}
      icon={l.mobile ? <Phone size={18} color="#0A6BF0" /> : undefined}
      hint={l.mobile ? "Calls them" : "Opens their profile"}
      onPress={l.mobile ? () => void Linking.openURL(`tel:${l.mobile!.replace(/\s+/g, "")}`) : () => router.push(`/teams/people/${l.employeeId}`)}
    />
  );
}

function PersonRow({
  name,
  title,
  subtitle,
  tone,
  icon,
  first,
  onPress,
  hint,
}: {
  name: string;
  title: string;
  subtitle: string;
  tone: "danger" | "warning" | "primary";
  icon?: React.ReactNode;
  first: boolean;
  onPress: () => void;
  hint?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}, ${subtitle}`} accessibilityHint={hint} onPress={onPress}>
      {({ pressed }) => (
        <View style={[styles.personRow, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, pressed && { backgroundColor: colors.surfaceSubtle }]}>
          <Avatar name={name} size={38} tone={tone} />
          <VStack gap={1} style={{ flex: 1 }}>
            <Text variant="subhead" weight="700" numberOfLines={1}>
              {title}
            </Text>
            <Text variant="footnote" color="muted" numberOfLines={2}>
              {subtitle}
            </Text>
          </VStack>
          {icon}
        </View>
      )}
    </Pressable>
  );
}

function TodayShift({ shift, tz }: { shift: TeamsShift; tz: string }) {
  const { colors } = useTheme();
  const dot = (clock?: string | null) => (clock === "clocked_in" ? colors.positiveFg : clock === "on_break" ? colors.warningFg : colors.borderStrong);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${timeIn(shift.startsAt, tz)} to ${timeIn(shift.endsAt, tz)}, ${shift.roleTitle}, ${shift.people.length} people`} onPress={() => router.push(`/teams/schedule/${shift.shiftId}`)}>
      {({ pressed }) => (
        <Card style={pressed ? { opacity: 0.85 } : undefined}>
          <HStack gap={space.sm} style={{ justifyContent: "space-between" }}>
            <VStack gap={1} style={{ flex: 1 }}>
              <Text variant="headline" weight="800">
                {timeIn(shift.startsAt, tz)} – {timeIn(shift.endsAt, tz)}
              </Text>
              <Text color="muted" variant="footnote">
                {shift.roleTitle} · {dayIn(shift.startsAt, tz)} · {hoursLabel(shift.people.reduce((t, p) => t + p.paidMinutes, 0))} paid
              </Text>
            </VStack>
            {shift.status === "draft" ? (
              <View style={[styles.pill, { backgroundColor: colors.neutralBg }]}>
                <Text variant="caption" weight="700" style={{ color: colors.neutralFg }}>
                  Draft
                </Text>
              </View>
            ) : shift.open ? (
              <View style={[styles.pill, { backgroundColor: colors.warningBg }]}>
                <Text variant="caption" weight="700" color="warningFg">
                  {shift.open} open
                </Text>
              </View>
            ) : null}
          </HStack>
          {shift.people.length ? (
            <VStack gap={space.sm}>
              {shift.people.map((p) => (
                <HStack key={p.assignmentId} gap={space.sm}>
                  <View>
                    <Avatar name={p.name} size={30} tone={p.clock === "clocked_in" ? "intelligence" : "primary"} />
                    <View style={[styles.statusDot, { backgroundColor: dot(p.clock), borderColor: colors.surface }]} />
                  </View>
                  <Text variant="subhead" style={{ flex: 1 }} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text variant="caption" weight="700" style={{ color: CLOCK_TONE[p.clock ?? "not_started"] === "positive" ? colors.positiveFg : CLOCK_TONE[p.clock ?? "not_started"] === "warning" ? colors.warningFg : colors.muted }}>
                    {CLOCK_LABEL[p.clock ?? "not_started"] ?? "Not in yet"}
                  </Text>
                </HStack>
              ))}
            </VStack>
          ) : null}
        </Card>
      )}
    </Pressable>
  );
}

function TeamsSkeleton() {
  const { colors } = useTheme();
  return (
    <SkeletonScreen>
      <Hero>
        <Skeleton onDark width={180} height={22} rounded={11} />
        <HStack gap={space.lg} style={{ marginTop: space.md }}>
          <Skeleton onDark width={96} height={96} rounded={48} />
          <VStack gap={10} style={{ flex: 1 }}>
            <Skeleton onDark width="80%" height={20} />
            <Skeleton onDark width="60%" height={12} />
          </VStack>
        </HStack>
        <HStack gap={space.sm} style={{ marginTop: space.lg }}>
          <Skeleton onDark width={90} height={40} rounded={20} />
          <Skeleton onDark width={110} height={40} rounded={20} />
        </HStack>
      </Hero>
      <HStack gap={space.md}>
        {[0, 1].map((i) => (
          <View key={i} style={[styles.tileSkeleton, { backgroundColor: colors.surface }, elevation(colors)]}>
            <Skeleton width={36} height={36} rounded={12} />
            <Skeleton width={80} height={10} />
            <Skeleton width={50} height={22} rounded={8} />
          </View>
        ))}
      </HStack>
    </SkeletonScreen>
  );
}

const styles = StyleSheet.create({
  lateHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: space.lg, paddingVertical: space.sm + 2 },
  personRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, alignSelf: "flex-start" },
  statusDot: { position: "absolute", right: -1, bottom: -1, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
  tileSkeleton: { flex: 1, borderRadius: radius.lg, padding: space.lg, gap: 10, minHeight: 104 },
});
