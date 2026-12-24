import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Building2, MapPin } from "lucide-react-native";
import { useState } from "react";
import { Pressable } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useLocationSearch } from "@/api/jobs-create";
import { TEAMS_KEY, type TeamsWorkspace } from "@/api/teams";
import { Button, Card, Chip, ChipBar, HStack, Screen, Section, Text, TextField, useToast, VStack } from "@/components/ui";
import { setTeamsWorkspace } from "@/lib/area";
import { useDebounced } from "@/lib/hooks";
import { space, useTheme } from "@/theme";

const INDUSTRIES = [
  { value: "retail", label: "Retail" },
  { value: "hospitality", label: "Hospitality" },
  { value: "restaurants", label: "Restaurants" },
  { value: "other", label: "Other" },
] as const;

const TZ_BY_STATE: Record<string, string> = {
  VIC: "Australia/Melbourne",
  NSW: "Australia/Sydney",
  ACT: "Australia/Sydney",
  QLD: "Australia/Brisbane",
  SA: "Australia/Adelaide",
  WA: "Australia/Perth",
  TAS: "Australia/Hobart",
  NT: "Australia/Darwin",
};

/** A workspace is one store or venue. Breaks follow its industry award. */
export default function NewWorkspace() {
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const [label, setLabel] = useState("");
  const [location, setLocation] = useState<{ label: string; state: string } | null>(null);
  const [q, setQ] = useState("");
  const debounced = useDebounced(q, 250);
  const matches = useLocationSearch(debounced);
  const [industry, setIndustry] = useState<(typeof INDUSTRIES)[number]["value"]>("retail");
  const save = useMutation({
    mutationFn: () =>
      api.post<{ workplace: TeamsWorkspace }>("/employer/teams/workspaces", {
        label: label.trim(),
        location: location!.label,
        industry,
        timezone: TZ_BY_STATE[location!.state] ?? "Australia/Melbourne",
      }),
    onSuccess: (r) => {
      setTeamsWorkspace(r.workplace.id);
      toast.success("Workspace created");
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Card>
          <VStack gap={space.md}>
            <TextField label="Name" value={label} onChangeText={setLabel} maxLength={80} placeholder="e.g. 123 Elizabeth Street" />
            {location ? (
              <HStack gap={space.xs} style={{ alignItems: "center" }}>
                <MapPin size={16} color={colors.primary} />
                <Text variant="headline">{location.label}</Text>
              </HStack>
            ) : null}
            <TextField label="Suburb or postcode" value={q} onChangeText={setQ} placeholder="e.g. Melbourne 3000" autoCorrect={false} />
            {(matches.data?.matches ?? []).map((m) => (
              <Pressable
                key={m.label}
                accessibilityRole="button"
                style={{ paddingVertical: space.sm }}
                onPress={() => {
                  setLocation({ label: m.label, state: m.state });
                  setQ("");
                }}
              >
                <Text>
                  {m.label} · {m.city} {m.state}
                </Text>
              </Pressable>
            ))}
          </VStack>
        </Card>
        <Section title="Industry" footer="Breaks and paid hours follow this industry's Fair Work award.">
          <ChipBar>
            {INDUSTRIES.map((i) => (
              <Chip key={i.value} label={i.label} selected={industry === i.value} onPress={() => setIndustry(i.value)} />
            ))}
          </ChipBar>
        </Section>
        <Text variant="footnote" color="muted">
          Set the clock-in area (the 500 m circle around your store) on the website under Details → Store locations.
        </Text>
        <Button label="Create workspace" icon={Building2} loading={save.isPending} disabled={label.trim().length < 2 || !location || save.isPending} onPress={() => save.mutate()} />
      </VStack>
    </Screen>
  );
}
