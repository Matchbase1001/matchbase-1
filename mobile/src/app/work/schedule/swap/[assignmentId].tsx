import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeftRight, Users } from "lucide-react-native";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { SWAPS_KEY, useSwapOptions } from "@/api/swaps";
import { Banner, Button, Chip, ChipBar, ErrorState, Screen, Section, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

/** Ask a teammate to take one of my shifts. They accept, then the manager approves. */
export default function SwapShift() {
  const { assignmentId } = useLocalSearchParams<{ assignmentId: string }>();
  const options = useSwapOptions(assignmentId);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [clientRequestId] = useState(() => `swap_${Math.random().toString(36).slice(2)}`);
  const toast = useToast();
  const qc = useQueryClient();
  const send = useMutation({
    mutationFn: () => api.post(`/employee/shifts/${assignmentId}/swap`, { toEmployeeId: to, note: note.trim() || undefined, clientRequestId }),
    onSuccess: () => {
      toast.success(t("Swap request sent"));
      void qc.invalidateQueries({ queryKey: SWAPS_KEY });
      router.back();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const list = options.data?.options ?? [];
  return (
    <Screen>
      <VStack gap={space.lg}>
        <Text color="muted">{t("Pick a teammate who can work this shift. When they accept, your manager approves the swap and the shift moves to them.")}</Text>
        {options.isPending ? <SkeletonList rows={3} /> : null}
        {options.isError ? <ErrorState error={options.error} onRetry={() => options.refetch()} /> : null}
        {options.data && !list.length ? (
          <Banner
            icon={Users}
            title={t("No one is free for this shift")}
            body={t("Teammates show here when they have the app, have set their availability for this time and can do the role. You can still cancel the shift if you're outside the cut-off.")}
          />
        ) : null}
        {list.length ? (
          <Section title={t("Teammates who can work it")}>
            <ChipBar>
              {list.map((o) => (
                <Chip key={o.employeeId} label={o.name} selected={to === o.employeeId} onPress={() => setTo(o.employeeId)} />
              ))}
            </ChipBar>
          </Section>
        ) : null}
        {list.length ? <TextField label={t("Message (optional)")} value={note} onChangeText={setNote} placeholder={t("e.g. Family event, happy to take your Sunday")} maxLength={500} /> : null}
        {list.length ? <Button label={t("Send swap request")} icon={ArrowLeftRight} disabled={!to || send.isPending} loading={send.isPending} onPress={() => send.mutate()} /> : null}
      </VStack>
    </Screen>
  );
}
