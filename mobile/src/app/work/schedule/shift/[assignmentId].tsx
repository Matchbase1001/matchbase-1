import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeftRight, Coffee, Info, MapPin, Navigation } from "lucide-react-native";
import { useState } from "react";
import { Linking, Platform, View } from "react-native";
import { hoursLabel } from "@/api/roster";
import { directionsUrl, useShiftDetails } from "@/api/staff";
import { Coworkers } from "@/components/work/coworkers";
import { Card, ErrorState, Hero, HeroButton, HeroChip, HeroStat, HStack, Screen, SkeletonList, Text, VStack } from "@/components/ui";
import { space, useTheme } from "@/theme";
import { locale, t } from "@/lib/i18n";

const hm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", timeZone: tz });

/** One shift: when, where (with directions), what to know before you arrive, and who you're working with. */
export default function ShiftDetailsScreen() {
  const { assignmentId } = useLocalSearchParams<{ assignmentId: string }>();
  const { colors } = useTheme();
  const q = useShiftDetails(assignmentId);
  const [now] = useState(() => Date.now());
  const d = q.data;
  const maps = d ? directionsUrl(d.place, Platform.OS === "ios") : null;
  const upcoming = d ? new Date(d.startsAt).getTime() > now : false;
  const breaks = d?.breaks ?? [];
  return (
    <Screen onRefresh={() => q.refetch()}>
      <VStack gap={space.lg}>
        {q.isPending ? <SkeletonList rows={4} /> : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}
        {d ? (
          <>
            <Hero>
              <HeroChip label={`${d.orgName}${d.area ? ` · ${d.area}` : ""}`} />
              <Text variant="display" style={{ color: "#FFFFFF", marginTop: space.sm }} numberOfLines={1} adjustsFontSizeToFit>
                {hm(d.startsAt, d.timezone)} – {hm(d.endsAt, d.timezone)}
              </Text>
              <Text variant="subhead" weight="600" style={{ color: "#FFFFFF" }}>
                {new Date(d.startsAt).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", timeZone: d.timezone })}
              </Text>
              <HStack gap={space.sm} style={{ marginTop: space.lg }}>
                <HeroStat value={hoursLabel(d.paidMinutes)} label={t("paid")} />
                <HeroStat value={breaks.length ? String(breaks.length) : "—"} label={t("breaks")} />
                <HeroStat value={d.team ? String(d.team.total) : "—"} label={t("on with you")} />
              </HStack>
              <HStack gap={space.sm} wrap style={{ marginTop: space.lg }}>
                {maps ? <HeroButton label={t("Directions")} solid icon={<Navigation size={15} color="#04332B" />} onPress={() => void Linking.openURL(maps)} /> : null}
                {upcoming ? <HeroButton label={t("Swap or can't make it?")} icon={<ArrowLeftRight size={15} color="#FFFFFF" />} onPress={() => router.push(`/work/schedule/swap/${d.assignmentId}`)} /> : null}
              </HStack>
            </Hero>

            <Card>
              <HStack gap={space.md} style={{ alignItems: "flex-start" }}>
                <MapPin size={20} color={colors.primary} />
                <VStack gap={2} style={{ flex: 1 }}>
                  <Text variant="headline">{d.place.label}</Text>
                  {d.place.address ? (
                    <Text color="muted" variant="subhead" selectable>
                      {d.place.address}
                    </Text>
                  ) : null}
                </VStack>
              </HStack>
              {d.place.notes ? (
                <HStack gap={space.md} style={{ alignItems: "flex-start" }}>
                  <Info size={20} color={colors.intelligence} />
                  <VStack gap={2} style={{ flex: 1 }}>
                    <Text variant="subhead" weight="700">
                      {t("Before you arrive")}
                    </Text>
                    <Text variant="subhead">{d.place.notes}</Text>
                  </VStack>
                </HStack>
              ) : null}
              {breaks.length ? (
                <HStack gap={space.md} style={{ alignItems: "flex-start" }}>
                  <Coffee size={20} color={colors.muted} />
                  <VStack gap={2} style={{ flex: 1 }}>
                    {breaks.map((b) => (
                      <Text key={b.startsAt} variant="subhead">
                        {hm(b.startsAt, d.timezone)} – {hm(b.endsAt, d.timezone)} · {b.paid ? t("paid rest break") : t("unpaid meal break")}
                      </Text>
                    ))}
                  </VStack>
                </HStack>
              ) : null}
            </Card>

            {d.team ? (
              <VStack gap={space.sm}>
                <Text variant="title3" weight="800" accessibilityRole="header" style={{ paddingHorizontal: space.xs }}>
                  {t("Your team on this shift")}
                </Text>
                <Coworkers details={d} />
              </VStack>
            ) : (
              <View />
            )}
          </>
        ) : null}
      </VStack>
    </Screen>
  );
}
