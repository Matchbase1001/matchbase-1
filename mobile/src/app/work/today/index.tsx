import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CalendarDays, Check, CheckSquare, ChevronRight, Circle, Clock, Coffee, Hand, LogIn, LogOut, MapPin, Megaphone, MessageCircle, QrCode, ShieldAlert, TriangleAlert, Users } from "lucide-react-native";
import { EmploymentClock, usePunch } from "@/app/candidate/clock";
import { useClockStatus, type ClockEmployment } from "@/api/clock";
import { hoursLabel, useMyShifts, usePickupShifts, type MyShift } from "@/api/roster";
import { useMyWeek } from "@/api/staff";
import { useMyWork } from "@/api/teams";
import { announcementHref, useChats } from "@/api/chat";
import { useAuth } from "@/auth/auth-provider";
import { openWeb } from "@/lib/web";
import {
  Avatar,
  Banner,
  Button,
  Card,
  ErrorState,
  Hero,
  HeroButton,
  HeroChip,
  HoldRing,
  HStack,
  Screen,
  Skeleton,
  SkeletonScreen,
  Text,
  Tile,
  TileRow,
  VStack,
} from "@/components/ui";
import { CandidateAreaSwitch } from "@/lib/area";
import { elevation, radius, space, useTheme } from "@/theme";
import { locale, t } from "@/lib/i18n";

/** Re-render every `ms` so countdowns stay current. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** "1h 20m", "45m", "2 days". */
function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins >= 48 * 60) return t("{n} days", { n: Math.round(mins / (24 * 60)) });
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
}

function greeting(hour: number) {
  return hour < 12 ? t("Morning") : hour < 17 ? t("Afternoon") : t("Evening");
}

const hm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: tz });

/** Today: the next shift and a hold-to-clock ring up top, then hours, pay, team news and what's coming. */
export default function Today() {
  const insets = useSafeAreaInsets();
  const { state } = useAuth();
  const clock = useClockStatus();
  const shifts = useMyShifts();
  const pickup = usePickupShifts();
  const myWeek = useMyWeek();
  const work = useMyWork();
  const chats = useChats();
  const now = useNow();
  const firstName = state.status === "signedIn" ? (state.me.user.name.trim().split(/\s+/)[0] ?? "") : "";
  const name = state.status === "signedIn" ? state.me.user.name : "";

  const week = work.data?.employments.map((e) => e.hours?.[1]).find(Boolean);
  const pay = work.data?.employments.map((e) => e.pay?.[0]).find(Boolean);
  const prep = work.data?.employments.map((e) => e.beforeFirstShift).find((b) => b && (b.tasks.length || b.payrollMissing));
  const upcoming = (shifts.data?.shifts ?? []).filter((s) => new Date(s.endsAt).getTime() > now);
  const employments = clock.data?.employments ?? [];

  // The hero follows whoever is clocked in; otherwise the next shift's employment.
  const active = employments.find((e) => e.state === "clocked_in" || e.state === "on_break");
  const heroShift = active ? upcoming.find((s) => s.employmentId === active.employmentId) : upcoming[0];
  const heroEmployment = active ?? employments.find((e) => e.employmentId === heroShift?.employmentId) ?? employments[0];
  const others = employments.filter((e) => e !== heroEmployment);
  const comingUp = upcoming.filter((s) => s !== heroShift).slice(0, 4);
  const unread = chats.data?.rooms.reduce((sum, r) => sum + r.unread, 0) ?? 0;
  const announcement = chats.data?.announcements[0];
  const openShifts = pickup.data?.shifts ?? [];
  const contract = myWeek.data?.jobs.find((j) => j.minWeeklyHours);

  return (
    <Screen
      contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ paddingTop: insets.top + space.md }}
      onRefresh={() => Promise.all([clock.refetch(), shifts.refetch(), pickup.refetch(), myWeek.refetch(), work.refetch(), chats.refetch()])}
    >
      <VStack gap={space.lg}>
        <HStack style={{ justifyContent: "space-between" }}>
          <VStack gap={2} style={{ flex: 1 }}>
            <Text variant="footnote" color="muted" weight="600">
              {new Date(now).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}
            </Text>
            <Text variant="title1" weight="800" accessibilityRole="header" style={{ letterSpacing: -0.4 }} numberOfLines={1}>
              {firstName ? `${greeting(new Date(now).getHours())}, ${firstName}` : t("Today")}
            </Text>
          </VStack>
          <Pressable accessibilityRole="button" accessibilityLabel={t("Account")} onPress={() => router.navigate("/work/more")} hitSlop={6}>
            <Avatar name={name || "?"} size={44} tone="intelligence" />
          </Pressable>
        </HStack>

        <CandidateAreaSwitch value="work" />

        {work.data?.employments
          .flatMap((e) => e.credentials ?? [])
          .map((c) => (
            <Banner
              key={`${c.credential}-${c.expiresOn}`}
              tone="warning"
              icon={ShieldAlert}
              title={`${c.credential} ${c.text}`}
              body={t("Renew it and upload the new one in your profile so you can keep being rostered.")}
            />
          ))}

        {clock.isPending ? (
          <TodaySkeleton />
        ) : clock.isError ? (
          <ErrorState error={clock.error} onRetry={() => clock.refetch()} />
        ) : heroEmployment ? (
          <ShiftHero employment={heroEmployment} shift={heroShift} now={now} />
        ) : (
          <Banner icon={Clock} title={t("You're not on a team yet")} body={t("When an employer adds you with this email, your clock appears here. Pull down to check again.")} />
        )}

        {others.map((e) => (
          <EmploymentClock key={e.employmentId} employment={e} />
        ))}

        {prep ? <BeforeFirstShift prep={prep} /> : null}

        {week ? (
          <TileRow>
            <Tile
              label={t("This week")}
              value={hoursLabel(week.workedMinutes)}
              suffix={` / ${hoursLabel(week.plannedMinutes)}`}
              progress={week.plannedMinutes ? week.workedMinutes / week.plannedMinutes : 0}
              hint={contract ? t("Rostered {r} of your {min}h minimum", { r: hoursLabel(contract.rosteredMinutes), min: contract.minWeeklyHours ?? 0 }) : undefined}
              hintTone={contract && contract.rosteredMinutes < (contract.minWeeklyHours ?? 0) * 60 ? "warning" : "muted"}
              accessibilityLabel={`${t("This week")}: ${hoursLabel(week.workedMinutes)} ${t("worked of")} ${hoursLabel(week.plannedMinutes)} ${t("rostered")}`}
              onPress={() => router.navigate("/work/hours")}
            />
            <Tile
              label={t("Pay this week")}
              value={pay && pay.grossCents > 0 ? `~$${Math.round(pay.grossCents / 100).toLocaleString(locale())}` : "—"}
              hint={pay && pay.grossCents > 0 ? t("+ ${superAmt} super · before tax", { superAmt: Math.round(pay.superCents / 100).toLocaleString(locale()) }) : t("Shows once your pay rate is set")}
              hintTone={pay && pay.grossCents > 0 ? "positive" : "muted"}
              onPress={() => router.navigate("/work/hours")}
            />
          </TileRow>
        ) : work.isPending ? (
          <TileRow>
            <TileSkeleton />
            <TileSkeleton />
          </TileRow>
        ) : null}

        {announcement ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${t("Announcement")} ${t("from")} ${announcement.by}: ${announcement.body}`} onPress={() => router.push(announcementHref(announcement))}>
            {({ pressed }) => (
              <Card style={pressed ? { opacity: 0.85 } : undefined}>
                <HStack gap={space.md} style={{ alignItems: "flex-start" }}>
                  <Avatar name={announcement.by} />
                  <VStack gap={3} style={{ flex: 1 }}>
                    <HStack gap={6}>
                      <Megaphone size={13} color="#0A6BF0" />
                      <Text variant="caption" color="muted" numberOfLines={1} style={{ flex: 1 }}>
                        <Text variant="caption" weight="700">
                          {announcement.by}
                        </Text>
                        {` · ${announcement.room} · ${new Date(announcement.at).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })}`}
                      </Text>
                    </HStack>
                    <Text variant="subhead" numberOfLines={4}>
                      {announcement.body}
                    </Text>
                  </VStack>
                </HStack>
              </Card>
            )}
          </Pressable>
        ) : null}

        <TileRow>
          <Tile label={t("Checklists")} hint={t("Opening and closing duties")} icon={CheckSquare} tone="intelligence" onPress={() => router.push("/checklists")} />
          <Tile
            label={t("Team chat")}
            hint={unread ? t("{n} new messages", { n: unread }) : t("Message your team")}
            hintTone={unread ? "primary" : "muted"}
            icon={MessageCircle}
            onPress={() => router.push("/chat")}
          />
        </TileRow>

        <VStack gap={space.sm}>
          <HStack style={{ justifyContent: "space-between", paddingHorizontal: space.xs }}>
            <Text variant="title3" weight="800" accessibilityRole="header">
              {t("Coming up")}
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.navigate("/work/schedule")} hitSlop={10}>
              <Text variant="subhead" color="primary" weight="700">
                {t("Full schedule")}
              </Text>
            </Pressable>
          </HStack>
          {shifts.isPending ? (
            <Card>
              <ShiftRowSkeleton />
              <ShiftRowSkeleton />
            </Card>
          ) : comingUp.length ? (
            <Card padded={false}>
              {comingUp.map((s, i) => (
                <ShiftRow key={s.assignmentId} shift={s} first={i === 0} />
              ))}
            </Card>
          ) : (
            <Card>
              <HStack gap={space.md}>
                <CalendarDays size={20} color="#5F6E84" />
                <Text color="muted" style={{ flex: 1 }}>
                  {heroShift ? t("Nothing else rostered yet. New shifts show up here.") : t("No upcoming shifts.")}
                </Text>
              </HStack>
            </Card>
          )}
          {openShifts.length ? (
            <Pressable accessibilityRole="button" onPress={() => router.push("/work/schedule/pickup")}>
              {({ pressed }) => (
                <Card style={pressed ? { opacity: 0.85 } : undefined}>
                  <HStack gap={space.md}>
                    <Hand size={20} color="#0A6BF0" />
                    <VStack gap={2} style={{ flex: 1 }}>
                      <Text variant="headline">{openShifts.length === 1 ? t("1 shift you can pick up") : t("{n} shifts you can pick up", { n: openShifts.length })}</Text>
                      <Text variant="footnote" color="muted" numberOfLines={1}>
                        {openShifts
                          .slice(0, 3)
                          .map((p) => `${new Date(p.startsAt).toLocaleDateString(locale(), { weekday: "short", day: "numeric", timeZone: p.timezone })} ${hm(p.startsAt, p.timezone)}`)
                          .join(" · ")}
                      </Text>
                    </VStack>
                    <ChevronRight size={18} color="#5F6E84" />
                  </HStack>
                </Card>
              )}
            </Pressable>
          ) : null}
        </VStack>
      </VStack>
    </Screen>
  );
}

function ShiftHero({ employment: e, shift, now }: { employment: ClockEmployment; shift: MyShift | undefined; now: number }) {
  const { colors } = useTheme();
  const { punch, busy, step, lastError, permDenied } = usePunch(e);
  const inShift = e.state === "clocked_in";
  const onBreak = e.state === "on_break";
  const area = e.areas[0];
  const tz = shift?.timezone ?? "Australia/Melbourne";
  const since = e.lastPunchAt ? new Date(e.lastPunchAt).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" }) : null;

  let chip: string;
  let dot: string | undefined;
  if (onBreak) {
    chip = since ? t("On a break since {time}", { time: since }) : t("On a break");
    dot = "#FBBF24";
  } else if (inShift) {
    chip = shift ? t("On shift · ends in {span}", { span: span(new Date(shift.endsAt).getTime() - now) }) : since ? t("Clocked in since {time}", { time: since }) : t("Clocked in");
    dot = colors.mint;
  } else if (e.lastPunchKind === "clock_out" && e.lastPunchAt && now - new Date(e.lastPunchAt).getTime() < 3 * 3_600_000) {
    chip = t("Clocked out at {time} · timesheet sent", { time: since ?? "" });
    dot = colors.mint;
  } else if (shift) {
    const startMs = new Date(shift.startsAt).getTime();
    chip = startMs > now ? t("Next shift · starts in {span}", { span: span(startMs - now) }) : t("Your shift has started");
    dot = startMs > now ? undefined : "#FBBF24";
  } else {
    chip = t("No shift rostered right now");
  }

  const method = e.clockMethod ?? "location";
  const scanOnly = method === "scan" && !onBreak;
  const openScanner = () => router.push({ pathname: "/candidate/clock/scan", params: { employmentId: e.employmentId } });
  const ringLabel = scanOnly
    ? inShift
      ? t("Scan QR code to clock out")
      : t("Scan QR code to clock in")
    : onBreak
      ? t("Hold to end break")
      : inShift
        ? t("Hold to clock out")
        : t("Hold to clock in");
  const needsAccept = shift?.status === "proposed";

  return (
    <Hero>
      <HeroChip label={chip} dot={dot} />
      {shift ? (
        <>
          <Text variant="display" style={{ color: "#FFFFFF", marginTop: space.sm }} numberOfLines={1} adjustsFontSizeToFit accessibilityLabel={`${hm(shift.startsAt, tz)} to ${hm(shift.endsAt, tz)}`}>
            {hm(shift.startsAt, tz)} – {hm(shift.endsAt, tz)}
          </Text>
          <Text variant="subhead" weight="600" style={{ color: "#FFFFFF" }} numberOfLines={1}>
            {new Date(shift.startsAt).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "short", timeZone: tz })} · {shift.workplaceLabel}
          </Text>
          <Text variant="footnote" color="heroMuted" numberOfLines={2}>
            {e.orgName} · {shift.roleTitle} · {hoursLabel(shift.paidMinutes)} {t("paid")}
            {shift.unpaidBreakMinutes ? ` · ${t("{n} min break", { n: shift.unpaidBreakMinutes })}` : ""}
          </Text>
        </>
      ) : (
        <>
          <Text variant="title1" weight="800" style={{ color: "#FFFFFF", marginTop: space.sm }}>
            {e.orgName}
          </Text>
          <Text variant="footnote" color="heroMuted">
            {e.roleTitle}
          </Text>
        </>
      )}

      <HStack gap={space.lg} style={{ marginTop: space.lg, alignItems: "center" }}>
        <HoldRing
          label={ringLabel}
          shortLabel={busy ? "" : onBreak ? t("End") : inShift ? t("Out") : t("Hold")}
          icon={onBreak ? Coffee : inShift ? LogOut : LogIn}
          busy={busy}
          color={inShift || onBreak ? "#FFFFFF" : colors.mint}
          ink={inShift || onBreak ? "#073475" : "#04332B"}
          onComplete={() => (scanOnly ? openScanner() : punch(onBreak ? "break_end" : inShift ? "clock_out" : "clock_in"))}
        />
        <VStack gap={6} style={{ flex: 1 }}>
          <Text variant="headline" weight="800" style={{ color: "#FFFFFF" }}>
            {busy ? (step ?? t("Saving…")) : ringLabel}
          </Text>
          {area ? (
            <HStack gap={5} style={{ alignItems: "flex-start" }}>
              <MapPin size={14} color={colors.mint} style={{ marginTop: 2 }} />
              <Text variant="footnote" color="heroMuted" style={{ flex: 1 }}>
                {t("Within {m} m of {place}", { m: area.radiusM, place: area.label })}
              </Text>
            </HStack>
          ) : null}
          {shift && !inShift && !onBreak ? (
            <Pressable accessibilityRole="link" hitSlop={8} onPress={() => router.push(needsAccept ? "/work/schedule" : `/work/schedule/swap/${shift.assignmentId}`)}>
              <Text variant="footnote" weight="600" style={{ color: "#FFFFFF", textDecorationLine: "underline" }}>
                {needsAccept ? t("Accept this shift") : t("Swap or can't make it?")}
              </Text>
            </Pressable>
          ) : null}
        </VStack>
      </HStack>

      {shift && shift.status !== "proposed" ? (
        <HStack gap={space.sm} wrap style={{ marginTop: space.md }}>
          <HeroButton label={t("Shift details and team")} icon={<Users size={15} color="#FFFFFF" />} onPress={() => router.push(`/work/schedule/shift/${shift.assignmentId}`)} />
        </HStack>
      ) : null}

      {method !== "location" && !onBreak ? (
        <HStack gap={space.sm} wrap style={{ marginTop: space.md }}>
          <HeroButton label={t("Scan QR code")} icon={<QrCode size={15} color={method === "scan" ? "#073475" : "#FFFFFF"} />} solid={method === "scan"} onPress={openScanner} />
        </HStack>
      ) : null}

      {inShift ? (
        <HStack gap={space.sm} wrap style={{ marginTop: space.md }}>
          <HeroButton label={t("Meal break")} icon={<Coffee size={15} color="#FFFFFF" />} onPress={() => punch("break_start", false)} />
          <HeroButton label={t("Rest break (paid)")} onPress={() => punch("break_start", true)} />
        </HStack>
      ) : null}

      {lastError ? (
        <View style={[styles.heroError, { backgroundColor: "rgba(229,72,77,0.22)" }]} accessibilityRole="alert">
          <TriangleAlert size={16} color="#FFFFFF" />
          <Text variant="footnote" style={{ color: "#FFFFFF", flex: 1 }}>
            {lastError}
          </Text>
        </View>
      ) : null}
      {permDenied ? <HeroButton label={t("Open location settings")} solid onPress={() => void Linking.openSettings()} /> : null}
    </Hero>
  );
}

type Prep = NonNullable<NonNullable<ReturnType<typeof useMyWork>["data"]>["employments"][number]["beforeFirstShift"]>;

function BeforeFirstShift({ prep }: { prep: Prep }) {
  const { colors } = useTheme();
  const total = prep.tasks.length + (prep.payrollMissing ? 1 : 0);
  const done = prep.tasks.filter((x) => x.status === "submitted").length;
  return (
    <Card>
      <HStack style={{ justifyContent: "space-between" }}>
        <Text variant="headline" weight="800">
          {t("Before your first shift")}
        </Text>
        <Text variant="caption" weight="700" color="primary">
          {done}/{total}
        </Text>
      </HStack>
      {prep.firstShift ? (
        <Text variant="footnote" color="muted">{`${t("First shift")}: ${new Date(prep.firstShift.startsAt).toLocaleString(locale(), { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: prep.firstShift.timezone })}${prep.firstShift.workplaceLabel ? ` · ${prep.firstShift.workplaceLabel}` : ""}`}</Text>
      ) : null}
      <View style={[styles.track, { backgroundColor: colors.primarySoft }]}>
        <View style={[styles.fill, { width: `${total ? Math.round((done / total) * 100) : 0}%`, backgroundColor: colors.primary }]} />
      </View>
      <VStack gap={space.sm}>
        {prep.tasks.map((task) => {
          const sent = task.status === "submitted";
          const fix = task.status === "needs_changes";
          return (
            <HStack key={task.kind} gap={space.sm} style={{ alignItems: "flex-start" }}>
              {sent ? <Check size={18} color={colors.positiveFg} /> : fix ? <TriangleAlert size={18} color={colors.warningFg} /> : <Circle size={18} color={colors.borderStrong} />}
              <Text variant="subhead" style={{ flex: 1 }}>
                {task.label}
                {sent ? <Text variant="footnote" color="muted">{` · ${t("sent, waiting for review")}`}</Text> : fix ? <Text variant="footnote" color="warningFg">{` · ${t("please update")}`}</Text> : null}
              </Text>
            </HStack>
          );
        })}
        {prep.payrollMissing ? (
          <HStack gap={space.sm} style={{ alignItems: "flex-start" }}>
            <Circle size={18} color={colors.borderStrong} />
            <Text variant="subhead" style={{ flex: 1 }}>
              {t("Tax, bank and super: your employer sends a Xero invite to set these up securely. Check your email.")}
            </Text>
          </HStack>
        ) : null}
      </VStack>
      <HStack gap={space.sm}>
        <View style={{ flex: 1 }}>
          <Button label={t("Offer and contract")} size="small" variant="secondary" onPress={() => router.push("/offers")} />
        </View>
        {prep.tasks.some((task) => task.status !== "submitted") ? (
          <View style={{ flex: 1 }}>
            <Button label={t("Complete onboarding")} size="small" onPress={() => void openWeb("/candidate/employee?view=employment")} />
          </View>
        ) : null}
      </HStack>
    </Card>
  );
}

function ShiftRow({ shift: s, first }: { shift: MyShift; first: boolean }) {
  const { colors } = useTheme();
  const d = new Date(s.startsAt);
  const dow = d.toLocaleDateString(locale(), { weekday: "short", timeZone: s.timezone }).toUpperCase();
  const day = d.toLocaleDateString(locale(), { day: "numeric", timeZone: s.timezone });
  const proposed = s.status === "proposed";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", timeZone: s.timezone })}, ${hm(s.startsAt, s.timezone)} to ${hm(s.endsAt, s.timezone)}, ${s.workplaceLabel}${proposed ? `, ${t("needs accepting")}` : ""}`}
      onPress={() => (proposed ? router.navigate("/work/schedule") : router.push(`/work/schedule/shift/${s.assignmentId}`))}
    >
      {({ pressed }) => (
        <View style={[styles.shiftRow, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }, pressed && { backgroundColor: colors.surfaceSubtle }]}>
          <View style={[styles.dateBlock, { backgroundColor: proposed ? colors.warningBg : colors.primarySoft }]}>
            <Text variant="caption" weight="800" style={{ color: proposed ? colors.warningFg : colors.primary, fontSize: 10, lineHeight: 12 }}>
              {dow}
            </Text>
            <Text variant="title3" weight="800" style={{ color: proposed ? colors.warningFg : colors.primary, lineHeight: 22 }}>
              {day}
            </Text>
          </View>
          <VStack gap={1} style={{ flex: 1 }}>
            <Text variant="headline">
              {hm(s.startsAt, s.timezone)} – {hm(s.endsAt, s.timezone)}
            </Text>
            <Text variant="footnote" color="muted" numberOfLines={1}>
              {s.workplaceLabel} · {s.roleTitle}
            </Text>
          </VStack>
          {proposed ? (
            <View style={[styles.pill, { backgroundColor: colors.warningBg }]}>
              <Text variant="caption" weight="700" color="warningFg">
                {t("Accept?")}
              </Text>
            </View>
          ) : s.waitingForApproval ? (
            <View style={[styles.pill, { backgroundColor: colors.neutralBg }]}>
              <Text variant="caption" weight="700" style={{ color: colors.neutralFg }}>
                {t("Pending")}
              </Text>
            </View>
          ) : (
            <View style={[styles.pill, { backgroundColor: colors.positiveBg }]}>
              <Text variant="caption" weight="700" color="positiveFg">
                {t("Confirmed")}
              </Text>
            </View>
          )}
        </View>
      )}
    </Pressable>
  );
}

/** Placeholder in the shape of the hero, so the screen doesn't jump when it loads. */
function TodaySkeleton() {
  return (
    <SkeletonScreen>
      <Hero>
        <Skeleton onDark width={170} height={22} rounded={11} />
        <Skeleton onDark width={220} height={34} rounded={10} style={{ marginTop: space.sm }} />
        <Skeleton onDark width={240} height={14} />
        <HStack gap={space.lg} style={{ marginTop: space.lg }}>
          <Skeleton onDark width={112} height={112} rounded={56} />
          <VStack gap={10} style={{ flex: 1 }}>
            <Skeleton onDark width="80%" height={16} />
            <Skeleton onDark width="60%" height={12} />
          </VStack>
        </HStack>
      </Hero>
    </SkeletonScreen>
  );
}

function TileSkeleton() {
  const { colors } = useTheme();
  return (
    <View style={[styles.tileSkeleton, { backgroundColor: colors.surface }, elevation(colors)]}>
      <Skeleton width={70} height={10} />
      <Skeleton width={100} height={22} rounded={8} />
      <Skeleton height={8} />
    </View>
  );
}

function ShiftRowSkeleton() {
  return (
    <HStack gap={space.md}>
      <Skeleton width={48} height={48} rounded={14} />
      <VStack gap={8} style={{ flex: 1 }}>
        <Skeleton width="55%" height={14} />
        <Skeleton width="40%" height={11} />
      </VStack>
    </HStack>
  );
}

const styles = StyleSheet.create({
  heroError: { flexDirection: "row", gap: 8, alignItems: "flex-start", padding: space.md, borderRadius: radius.md, marginTop: space.md },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  shiftRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  dateBlock: { width: 48, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  tileSkeleton: { flexBasis: "46%", flexGrow: 1, borderRadius: radius.lg, padding: space.lg, gap: 10, minHeight: 104 },
});
