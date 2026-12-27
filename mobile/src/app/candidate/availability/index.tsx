import type { AvailabilityResponse, UpdateAvailabilityRequest, UpdateAvailabilityResponse } from "@contracts";
import { fullyAvailableWeek, isFullyAvailable, summariseAvailability, totalAvailableHours } from "@domain/time";
import { WEEKDAYS, type WeeklyAvailability } from "@domain/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { CalendarClock, Globe } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useAvailability } from "@/api/queries";
import { DayEditor } from "@/components/candidate/day-editor";
import { Banner, Button, Card, Chip, ErrorState, HStack, Screen, Section, SkeletonList, Stepper, SwitchRow, Text, TextField, useToast, VStack } from "@/components/ui";
import { formatDate, pluralise } from "@/lib/format";
import { space, useTheme } from "@/theme";

function isValidTimeZone(tz: string): boolean {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const DEVICE_TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
})();

export default function Availability() {
  const query = useAvailability();
  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={4} />
      </Screen>
    );
  }
  if (query.isError) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Screen>
    );
  }
  // Remount after each save so the editor starts from what the server stored.
  return <AvailabilityEditor key={query.data.updatedAt} data={query.data} />;
}

function AvailabilityEditor({ data }: { data: AvailabilityResponse }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<WeeklyAvailability>(data.availability);
  const [share, setShare] = useState<string[]>(() => data.activeApplications.map((a) => a.id));
  const [tzText, setTzText] = useState(data.availability.timezone);

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(data.availability), [draft, data]);
  const tzValid = isValidTimeZone(tzText.trim());

  const save = useMutation({
    mutationFn: () => {
      const body: UpdateAvailabilityRequest = {
        availability: {
          timezone: draft.timezone,
          days: Object.fromEntries(WEEKDAYS.map((d) => [d, { ...draft.days[d], blocks: [...draft.days[d].blocks].sort((a, b) => a.start - b.start) }])) as WeeklyAvailability["days"],
          maxWeeklyHours: draft.maxWeeklyHours,
          minWeeklyHours: draft.minWeeklyHours,
        },
        shareWithApplicationIds: share,
      };
      return api.put<UpdateAvailabilityResponse>("/candidate/availability", body);
    },
    onSuccess: async (res) => {
      toast.success(res.updatedApplications ? `Availability saved and shared with ${pluralise(res.updatedApplications, "application")}.` : "Availability saved.");
      await queryClient.invalidateQueries({ queryKey: keys.candidate.all });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const total = totalAvailableHours(draft);
  const saveButton = <Button label={dirty ? "Save availability" : "Saved"} disabled={!dirty || !tzValid} loading={save.isPending} onPress={() => save.mutate()} />;

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () =>
            dirty ? (
              <Pressable onPress={() => save.mutate()} disabled={!tzValid || save.isPending} accessibilityRole="button" accessibilityLabel="Save availability" hitSlop={10}>
                <Text variant="headline" color="primary">
                  Save
                </Text>
              </Pressable>
            ) : null,
        }}
      />
      <Card>
        <HStack>
          <CalendarClock size={18} color={colors.intelligence} />
          <Text variant="headline" style={{ flex: 1 }}>
            {summariseAvailability(draft)}
          </Text>
        </HStack>
        <Text variant="footnote" color="muted">
          {total} hours a week stated · Last updated {formatDate(data.updatedAt)}
        </Text>
        {dirty ? <Banner tone="warning" body="You have unsaved changes." /> : null}
      </Card>

      <Button
        label="Fully available"
        variant={isFullyAvailable(draft) ? "primary" : "secondary"}
        disabled={save.isPending}
        onPress={() => setDraft(fullyAvailableWeek(draft))}
      />
      <VStack gap={space.md}>
        {WEEKDAYS.map((d) => (
          <DayEditor key={d} day={d} value={draft.days[d]} onChange={(v) => setDraft({ ...draft, days: { ...draft.days, [d]: v } })} />
        ))}
      </VStack>

      <Card>
        <HStack>
          <Globe size={18} color={colors.primary} />
          <Text variant="headline">Time zone</Text>
        </HStack>
        <TextField
          label="IANA time zone"
          value={tzText}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(t) => {
            setTzText(t);
            if (isValidTimeZone(t.trim())) setDraft({ ...draft, timezone: t.trim() });
          }}
          error={tzValid ? null : "Enter a time zone like Australia/Sydney."}
        />
        {DEVICE_TZ && DEVICE_TZ !== draft.timezone ? (
          <Chip
            label={`Use this device's zone (${DEVICE_TZ})`}
            selected={false}
            onPress={() => {
              setTzText(DEVICE_TZ);
              setDraft({ ...draft, timezone: DEVICE_TZ });
            }}
          />
        ) : null}
      </Card>

      <Section title="Weekly hours" footer="Employers see this limit next to your availability.">
        <SwitchRow title="Set a maximum" value={draft.maxWeeklyHours !== undefined} onValueChange={(on) => setDraft({ ...draft, maxWeeklyHours: on ? Math.min(Math.max(Math.round(total) || 20, 1), 80) : undefined })} />
        {draft.maxWeeklyHours !== undefined ? (
          <VStack style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
            <Stepper label="Maximum hours a week" value={draft.maxWeeklyHours} min={1} max={80} step={1} format={(v) => `${v} h`} onChange={(v) => setDraft({ ...draft, maxWeeklyHours: v })} />
          </VStack>
        ) : null}
      </Section>

      {data.activeApplications.length ? (
        <Section title="Share with active applications" footer="Selected employers see your updated times straight away, and your compatibility is recalculated.">
          {data.activeApplications.map((a) => (
            <SwitchRow key={a.id} title={a.label} value={share.includes(a.id)} onValueChange={(on) => setShare(on ? [...share, a.id] : share.filter((x) => x !== a.id))} />
          ))}
        </Section>
      ) : null}

      {saveButton}
    </Screen>
  );
}
