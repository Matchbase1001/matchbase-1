import { ChevronDown, ChevronUp, Search, ShieldCheck, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import type { Coworker, ShiftDetails } from "@/api/staff";
import { Avatar, Card, HStack, Text, VStack } from "@/components/ui";
import { radius, space, useTheme } from "@/theme";
import { t } from "@/lib/i18n";

const SHOW = 6;
const hm = (iso: string, tz: string) => new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz }).replace(":00", "").replace(/\s/g, "").toLowerCase();

function PersonRow({ p, tz, first }: { p: Coworker; tz: string; first: boolean }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${p.name}${p.lead ? `, ${t("supervisor")}` : ""}, ${p.role}, ${hm(p.startsAt, tz)} to ${hm(p.endsAt, tz)}`}
      style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
    >
      <Avatar name={p.name} size={30} tone={p.lead ? "intelligence" : undefined} />
      <VStack gap={1} style={{ flex: 1 }}>
        <HStack gap={6} style={{ alignItems: "center" }}>
          <Text variant="subhead" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>
            {p.name}
          </Text>
          {p.lead ? <ShieldCheck size={14} color={colors.intelligence} /> : null}
        </HStack>
        <Text variant="footnote" color="muted" numberOfLines={1}>
          {p.role}
        </Text>
      </VStack>
      <Text variant="footnote" color="muted">
        {hm(p.startsAt, tz)}–{hm(p.endsAt, tz)}
      </Text>
    </View>
  );
}

/**
 * Who else is on while you are. Small shifts list everyone. Big ones (an event with 50+ on)
 * show the supervisors and your own area, with the other areas as counts, so it never
 * turns into a wall of names. Long lists fold away behind "Show all", with a search box.
 */
export function Coworkers({ details }: { details: ShiftDetails }) {
  const { colors } = useTheme();
  const team = details.team;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const tz = details.timezone;
  const people = useMemo(() => {
    const all = team?.people ?? [];
    const s = q.trim().toLowerCase();
    return s ? all.filter((p) => p.name.toLowerCase().includes(s) || p.role.toLowerCase().includes(s)) : all;
  }, [team, q]);
  if (!team) return null;
  if (!team.total) {
    return (
      <Card>
        <HStack gap={space.md}>
          <Users size={20} color={colors.muted} />
          <Text color="muted" style={{ flex: 1 }}>
            {t("Nobody else is rostered with you yet.")}
          </Text>
        </HStack>
      </Card>
    );
  }
  const shown = open ? people : people.slice(0, SHOW);
  const listTitle = team.grouped || team.mode === "area" ? t("In {area} with you", { area: team.area }) : t("Also working");
  return (
    <VStack gap={space.md}>
      {team.leads.length ? (
        <VStack gap={space.xs}>
          <Text variant="footnote" weight="700" color="muted" style={styles.label}>
            {t("WHO TO ASK")}
          </Text>
          <Card padded={false}>
            {team.leads.map((p, i) => (
              <PersonRow key={`${p.name}-${p.startsAt}`} p={p} tz={tz} first={i === 0} />
            ))}
          </Card>
        </VStack>
      ) : null}

      <VStack gap={space.xs}>
        <HStack style={{ justifyContent: "space-between", alignItems: "flex-end" }}>
          <Text variant="footnote" weight="700" color="muted" style={styles.label}>
            {listTitle.toUpperCase()} · {team.people.length}
          </Text>
        </HStack>
        {team.people.length > SHOW && open ? (
          <View style={[styles.search, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <Search size={16} color={colors.muted} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t("Search by name or role")}
              placeholderTextColor={colors.muted}
              accessibilityLabel={t("Search by name or role")}
              style={{ flex: 1, color: colors.foreground, fontSize: 16, paddingVertical: 8 }}
              autoCorrect={false}
            />
          </View>
        ) : null}
        {team.people.length ? (
          <Card padded={false}>
            {shown.map((p, i) => (
              <PersonRow key={`${p.name}-${p.startsAt}-${i}`} p={p} tz={tz} first={i === 0} />
            ))}
            {!shown.length ? (
              <Text color="muted" style={{ padding: space.lg }}>
                {t("No one matches.")}
              </Text>
            ) : null}
            {team.people.length > SHOW ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setOpen((o) => !o);
                  setQ("");
                }}
                style={({ pressed }) => [styles.more, { borderTopColor: colors.border }, pressed && { backgroundColor: colors.surfaceSubtle }]}
              >
                <Text variant="subhead" weight="700" color="primary">
                  {open ? t("Show fewer") : t("Show all {n}", { n: team.people.length })}
                </Text>
                {open ? <ChevronUp size={16} color={colors.primary} /> : <ChevronDown size={16} color={colors.primary} />}
              </Pressable>
            ) : null}
          </Card>
        ) : (
          <Text color="muted" variant="footnote" style={{ paddingHorizontal: space.xs }}>
            {t("You're the only one in {area} at this time.", { area: team.area })}
          </Text>
        )}
      </VStack>

      {team.otherAreas.length ? (
        <VStack gap={space.xs}>
          <Text variant="footnote" weight="700" color="muted" style={styles.label}>
            {t("ELSEWHERE ON SITE")}
          </Text>
          <View style={styles.chips}>
            {team.otherAreas.map((a) => (
              <View key={a.area} style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text variant="footnote" weight="700">
                  {a.area}
                </Text>
                <Text variant="footnote" color="muted">
                  {a.count}
                </Text>
              </View>
            ))}
          </View>
          <Text variant="footnote" color="muted" style={{ paddingHorizontal: space.xs }}>
            {t("{n} people on site with you in total.", { n: team.total + 1 })}
          </Text>
        </VStack>
      ) : null}
    </VStack>
  );
}

const styles = StyleSheet.create({
  label: { paddingHorizontal: space.xs, letterSpacing: 0.4 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10, minHeight: 52 },
  more: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  search: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, borderWidth: 1 },
});
