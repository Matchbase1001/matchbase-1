import { Coffee, LogIn, LogOut, MapPin, QrCode, Smartphone, TriangleAlert, UserCog } from "lucide-react-native";
import { View } from "react-native";
import type { ClockLogEntry } from "@/api/teams";
import { Avatar, Card, HStack, Text, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { radius, space, useTheme } from "@/theme";

const KIND: Record<string, { label: string; icon: typeof LogIn }> = {
  clock_in: { label: "In", icon: LogIn },
  clock_out: { label: "Out", icon: LogOut },
  break_start: { label: "Break", icon: Coffee },
  break_end: { label: "Back", icon: Coffee },
};
const METHOD: Record<string, typeof QrCode> = { qr: QrCode, gps: MapPin, manager: UserCog, app: Smartphone };
const STATE: Record<string, string> = { clocked_in: "Working", on_break: "On break", clocked_out: "Finished", not_started: "Not in" };

/** Today's clock ins and outs at the workplace: who, when, and how (QR code, GPS or a manager). */
export function ClockLogCard({ entries, tz }: { entries: ClockLogEntry[]; tz: string }) {
  const { colors } = useTheme();
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const here = entries.filter((e) => e.state === "clocked_in" || e.state === "on_break").length;
  return (
    <Card>
      <VStack gap={space.sm}>
        <HStack style={{ justifyContent: "space-between", alignItems: "center" }}>
          <Text variant="headline" weight="800">
            {t("Clock-ins today")}
          </Text>
          <Text variant="footnote" color="muted">
            {t("{n} here now", { n: here })}
          </Text>
        </HStack>
        {entries.length === 0 ? (
          <Text color="muted" variant="subhead">
            {t("Nobody has clocked in here today yet.")}
          </Text>
        ) : null}
        {entries.map((e) => {
          const working = e.state === "clocked_in" || e.state === "on_break";
          return (
            <VStack key={e.employeeId} gap={6} style={{ paddingVertical: 6 }}>
              <HStack gap={space.sm} style={{ alignItems: "center" }}>
                <Avatar name={e.name} size={30} />
                <Text weight="700" style={{ flex: 1 }} numberOfLines={1}>
                  {e.name}
                </Text>
                <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: e.state === "on_break" ? colors.warningBg : working ? colors.positiveBg : colors.surfaceSubtle }}>
                  <Text variant="caption" weight="700" style={{ color: e.state === "on_break" ? colors.warningFg : working ? colors.positiveFg : colors.muted }}>
                    {t(STATE[e.state] ?? "Not in")}
                  </Text>
                </View>
              </HStack>
              <HStack gap={6} wrap>
                {e.punches.map((p, i) => {
                  const k = KIND[p.kind] ?? KIND.clock_in!;
                  const M = METHOD[p.method] ?? LogIn;
                  const ink = p.flagged ? colors.dangerFg : colors.foreground;
                  return (
                    <View
                      key={`${p.at}-${i}`}
                      accessibilityLabel={`${k.label} ${time(p.at)} ${p.method === "qr" ? "QR code" : p.method === "gps" ? "GPS" : p.method}${p.flagged ? ", location didn't match" : ""}`}
                      style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: radius.sm, borderWidth: 1, borderColor: p.flagged ? colors.dangerFg : colors.border, backgroundColor: p.flagged ? colors.dangerBg : undefined, paddingHorizontal: 7, paddingVertical: 4 }}
                    >
                      <k.icon size={12} color={ink} />
                      <Text variant="caption" style={{ color: ink }}>
                        {t(k.label)} {time(p.at)}
                      </Text>
                      <M size={11} color={colors.muted} />
                      {p.flagged ? <TriangleAlert size={11} color={colors.dangerFg} /> : null}
                    </View>
                  );
                })}
              </HStack>
            </VStack>
          );
        })}
      </VStack>
    </Card>
  );
}
