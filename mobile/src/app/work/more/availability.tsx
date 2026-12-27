import { useMutation, useQueryClient } from "@tanstack/react-query";
import { WEEKDAYS, type WeeklyAvailability } from "@domain/types";
import { emptyAvailability, fullyAvailableWeek, isFullyAvailable, summariseAvailability } from "@domain/time";
import { Save } from "lucide-react-native";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { useMyWork, type MyWork } from "@/api/teams";
import { DayEditor } from "@/components/candidate/day-editor";
import { Button, Card, Chip, ChipBar, ErrorState, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

/** Workplace availability: what the roster and auto-roster use. Starts from what they gave when applying. */
export default function WorkAvailability() {
  const work = useMyWork();
  const [picked, setPicked] = useState<string | null>(null);
  if (work.isPending) {
    return (
      <Screen>
        <SkeletonList rows={4} />
      </Screen>
    );
  }
  if (work.isError) {
    return (
      <Screen>
        <ErrorState error={work.error} onRetry={() => work.refetch()} />
      </Screen>
    );
  }
  const list = work.data.employments;
  const current = list.find((e) => e.employmentId === picked) ?? list[0];
  if (!current) {
    return (
      <Screen>
        <Text color="muted">{t("You're not on a team yet.")}</Text>
      </Screen>
    );
  }
  return (
    <Screen>
      <VStack gap={space.lg}>
        {list.length > 1 ? (
          <ChipBar>
            {list.map((e) => (
              <Chip key={e.employmentId} label={e.orgName} selected={e.employmentId === current.employmentId} onPress={() => setPicked(e.employmentId)} />
            ))}
          </ChipBar>
        ) : null}
        <Editor key={current.employmentId} employment={current} />
      </VStack>
    </Screen>
  );
}

function Editor({ employment }: { employment: MyWork["employments"][number] }) {
  const toast = useToast();
  const qc = useQueryClient();
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "Australia/Melbourne";
    } catch {
      return "Australia/Melbourne";
    }
  })();
  const [draft, setDraft] = useState<WeeklyAvailability>(() => employment.availability ?? emptyAvailability(tz));
  const save = useMutation({
    mutationFn: () => api.put("/employee/availability", { employmentId: employment.employmentId, availability: draft }),
    onSuccess: () => {
      toast.success(`${t("Saved")}: ${employment.orgName}`);
      void qc.invalidateQueries({ queryKey: ["employee"] });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <VStack gap={space.lg}>
      <Card>
        <Text color="muted" variant="footnote">
          {employment.orgName} uses this to roster you. One-off days off go in Requests → Can&apos;t work.
        </Text>
        <Text variant="subhead" style={{ marginTop: space.xs }}>
          {summariseAvailability(draft)}
        </Text>
      </Card>
      <Button
        label="Fully available"
        variant={isFullyAvailable(draft) ? "primary" : "secondary"}
        disabled={save.isPending}
        onPress={() => setDraft(fullyAvailableWeek(draft))}
      />
      <Section>
        {WEEKDAYS.map((d) => (
          <DayEditor key={d} day={d} value={draft.days[d]} onChange={(v) => setDraft({ ...draft, days: { ...draft.days, [d]: v } })} />
        ))}
      </Section>
      <Button label={t("Save availability")} icon={Save} loading={save.isPending} disabled={save.isPending} onPress={() => save.mutate()} />
    </VStack>
  );
}
