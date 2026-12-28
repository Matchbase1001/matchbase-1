import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, HelpCircle, MapPin, QrCode } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { TEAMS_KEY } from "@/api/teams";
import { Banner, Card, ErrorState, HStack, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { useTeamsWorkspace } from "@/lib/area";
import { t } from "@/lib/i18n";
import { openWeb } from "@/lib/web";
import { radius, space, useTheme } from "@/theme";

type Method = "location" | "scan_or_location" | "scan";
type Overview = { workplaces: { id: string; label: string; method: Method; tablets: number; radiusM: number | null }[]; canEdit: boolean };

const OPTIONS: { id: Method; title: string; short: string; how: string; needs: string; best: string; icon: typeof MapPin }[] = [
  {
    id: "location",
    title: "Phone location (GPS) only",
    short: "Hold the ring in the app at the shop.",
    how: "Staff hold the clock-in ring in the app. It works when their phone's GPS is inside the area you set around the shop.",
    needs: "A GPS area for the shop. No tablet.",
    best: "Small teams you trust, or places with no tablet.",
    icon: MapPin,
  },
  {
    id: "scan_or_location",
    title: "Scan the QR code, or phone location",
    short: "Scan the tablet, or use GPS as a backup.",
    how: "Staff scan the QR code on the tablet, or use GPS if the tablet is off or they can't scan.",
    needs: "A tablet and a GPS area.",
    best: "Moving to QR codes, while keeping a backup.",
    icon: QrCode,
  },
  {
    id: "scan",
    title: "Scan the QR code (required)",
    short: "Only scanning the tablet works.",
    how: "Staff can only clock in and out by scanning the tablet's QR code. GPS is still saved, and a mismatch is flagged on the timesheet.",
    needs: "A tablet that's on whenever people start or finish, and everyone on the latest app.",
    best: "The strongest proof someone is really at work, such as big events.",
    icon: QrCode,
  },
];

/** Choose how staff clock in at each workplace, with what each option means. */
export default function ClockMethodScreen() {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const remembered = useTeamsWorkspace();
  const [help, setHelp] = useState<Method | null>(null);
  const q = useQuery({ queryKey: [...TEAMS_KEY, "clock-method"], queryFn: () => api.get<Overview>("/employer/teams/clock-method") });
  const save = useMutation({
    mutationFn: (args: { workplaceId: string; method: Method }) => api.post("/employer/teams/clock-method", args),
    onSuccess: () => {
      toast.success(t("Saved"));
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  if (q.isPending) {
    return (
      <Screen>
        <SkeletonList rows={3} />
      </Screen>
    );
  }
  if (q.isError) {
    return (
      <Screen>
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      </Screen>
    );
  }
  const list = q.data.workplaces;
  const places = remembered ? [...list.filter((w) => w.id === remembered), ...list.filter((w) => w.id !== remembered)] : list;
  return (
    <Screen>
      <VStack gap={space.lg}>
        {places.map((w) => (
          <Section key={w.id} title={w.label} footer={w.radiusM ? t("GPS area: {m} m around the shop.", { m: w.radiusM }) : t("No GPS area yet: set one in Clock-in area.")}>
            {w.method !== "location" && !w.tablets ? <Banner tone="warning" body={t("No tablet is set up here yet, so nobody can scan. Set one up on the website: Time & attendance.")} /> : null}
            <Card padded={false}>
              {OPTIONS.map((o, i) => {
                const on = w.method === o.id;
                return (
                  <View key={o.id} style={{ borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                    <HStack gap={space.sm} style={{ alignItems: "center", padding: space.md }}>
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on, disabled: !q.data.canEdit }}
                        disabled={!q.data.canEdit || save.isPending}
                        onPress={() => save.mutate({ workplaceId: w.id, method: o.id })}
                        style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm }}
                      >
                        <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? colors.primary : colors.borderStrong, backgroundColor: on ? colors.primary : undefined, alignItems: "center", justifyContent: "center" }}>
                          {on ? <Check size={14} color={colors.primaryForeground} /> : null}
                        </View>
                        <VStack gap={2} style={{ flex: 1 }}>
                          <Text weight="700">{t(o.title)}</Text>
                          <Text variant="footnote" color="muted">
                            {t(o.short)}
                          </Text>
                        </VStack>
                      </Pressable>
                      <Pressable accessibilityRole="button" accessibilityLabel={t("What does this mean?")} hitSlop={10} onPress={() => setHelp(help === o.id ? null : o.id)}>
                        <HelpCircle size={20} color={help === o.id ? colors.primary : colors.muted} />
                      </Pressable>
                    </HStack>
                    {help === o.id ? (
                      <VStack gap={4} style={{ marginHorizontal: space.md, marginBottom: space.md, padding: space.sm, borderRadius: radius.sm, backgroundColor: colors.surfaceSubtle }}>
                        <Text variant="footnote">{t(o.how)}</Text>
                        <Text variant="footnote" color="muted">
                          <Text variant="footnote" weight="700">
                            {t("Needs:")}{" "}
                          </Text>
                          {t(o.needs)}
                        </Text>
                        <Text variant="footnote" color="muted">
                          <Text variant="footnote" weight="700">
                            {t("Best for:")}{" "}
                          </Text>
                          {t(o.best)}
                        </Text>
                      </VStack>
                    ) : null}
                  </View>
                );
              })}
            </Card>
          </Section>
        ))}
        <Pressable accessibilityRole="link" onPress={() => void openWeb("/employer/time#clock-tablet")}>
          <Text variant="footnote" color="primary" style={{ textAlign: "center" }}>
            {t("Set up the clock-in tablet on the website")}
          </Text>
        </Pressable>
        {!q.data.canEdit ? <Text variant="footnote" color="muted">{t("Only someone with settings access can change this.")}</Text> : null}
      </VStack>
    </Screen>
  );
}
