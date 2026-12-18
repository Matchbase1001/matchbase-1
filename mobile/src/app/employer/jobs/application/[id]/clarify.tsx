import type { RequestClarificationResponse } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { CircleCheck, MessageCircleQuestionMark } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useApplicationDetail } from "@/api/queries";
import { Banner, Button, EmptyState, Screen, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { pluralise } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

export default function RequestClarification() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const query = useApplicationDetail(id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () => api.post<RequestClarificationResponse>(`/employer/applications/${encodeURIComponent(id)}/clarifications`, { keys: selected }),
    onSuccess: async (res) => {
      toast.success(`${pluralise(res.sent, "question")} sent. The candidate sees ${res.sent === 1 ? "it" : "them"} in the app.`);
      await queryClient.invalidateQueries({ queryKey: keys.employer.all });
      router.back();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={2} />
      </Screen>
    );
  }
  const a = query.data;
  const options = a?.missing.filter((m) => !m.alreadyAsked) ?? [];
  if (!a || !options.length) {
    return (
      <Screen>
        <EmptyState icon={MessageCircleQuestionMark} title="Nothing to ask" body="Every unknown has already been asked, or the candidate's information is complete." />
      </Screen>
    );
  }
  const overLimit = selected.length > a.clarificationAllowance;

  return (
    <Screen>
      <Text variant="subhead" color="muted">
        Suggested questions for {a.candidate.name}, generated from the job&apos;s requirements. Select the ones to send.
      </Text>
      {error ? <Banner tone="danger" body={error} /> : null}
      <VStack gap={space.sm}>
        {options.map((m) => {
          const on = selected.includes(m.key);
          return (
            <Pressable
              key={m.key}
              onPress={() => {
                haptic.tap();
                setSelected(on ? selected.filter((k) => k !== m.key) : [...selected, m.key]);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${m.question}. ${m.reason}`}
              style={[styles.option, { backgroundColor: on ? colors.primarySoft : colors.surface, borderColor: on ? colors.primary : colors.border }]}
            >
              <View style={[styles.check, { borderColor: on ? colors.primary : colors.borderStrong, backgroundColor: on ? colors.primary : "transparent" }]}>{on ? <CircleCheck size={14} color={colors.primaryForeground} /> : null}</View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="subhead" weight="600">
                  {m.question}
                </Text>
                <Text variant="footnote" color="muted">
                  {m.reason}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </VStack>
      <Text variant="footnote" color={overLimit ? "dangerFg" : "muted"}>
        {a.clarificationAllowance} more {a.clarificationAllowance === 1 ? "question" : "questions"} allowed this week for this candidate. Candidates can decline to answer.
      </Text>
      <Button
        label={selected.length ? `Send ${pluralise(selected.length, "question")}` : "Select questions"}
        disabled={!selected.length || overLimit}
        loading={send.isPending}
        onPress={() =>
          Alert.alert("Send to the candidate?", `${a.candidate.name} will see ${selected.length === 1 ? "this question" : "these questions"} in the Matchbase app. No email or push notification is sent.`, [
            { text: "Cancel", style: "cancel" },
            { text: "Send", onPress: () => send.mutate() },
          ])
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: "row", gap: space.md, padding: space.lg, borderRadius: radius.md, borderWidth: 1 },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center", marginTop: 1 },
});
