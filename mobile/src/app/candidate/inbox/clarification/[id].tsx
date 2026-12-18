import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { MessageCircleQuestionMark, Sparkles } from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useInbox } from "@/api/queries";
import { Banner, Button, Chip, EmptyState, HStack, Screen, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";

export default function AnswerClarification() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const inbox = useInbox();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [value, setValue] = useState<string | number | boolean | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const item = inbox.data?.clarifications.pending.find((c) => c.id === id);

  const done = async (message: string) => {
    toast.success(message);
    await queryClient.invalidateQueries({ queryKey: keys.candidate.all });
    router.back();
  };
  const answer = useMutation({
    mutationFn: (v: string | number | boolean) => api.post<{ message?: string }>(`/candidate/clarifications/${encodeURIComponent(id)}/answer`, { value: v }),
    onSuccess: (res) => done(res.message ?? "Answer sent."),
    onError: (err) => {
      haptic.error();
      setError(errorMessage(err));
    },
  });
  const decline = useMutation({
    mutationFn: () => api.post<{ message?: string }>(`/candidate/clarifications/${encodeURIComponent(id)}/decline`),
    onSuccess: (res) => done(res.message ?? "Question declined."),
    onError: (err) => setError(errorMessage(err)),
  });

  if (inbox.isPending) {
    return (
      <Screen>
        <SkeletonList rows={1} />
      </Screen>
    );
  }
  if (!item) {
    return (
      <Screen>
        <EmptyState icon={MessageCircleQuestionMark} title="This question is closed" body="It may already be answered, or the employer withdrew it." actionLabel="Back to Inbox" onAction={() => router.back()} />
      </Screen>
    );
  }

  const numeric = item.answerType === "number" || item.answerType === "money";
  const current: string | number | boolean | null = item.answerType === "yes_no" || item.answerType === "choice" ? value : numeric ? (text.trim() && Number.isFinite(Number(text)) ? Number(text) : null) : text.trim() || null;
  const dateInvalid = item.answerType === "date" && !!text && !/^\d{4}-\d{2}-\d{2}$/.test(text.trim());

  return (
    <Screen>
      <VStack gap={space.sm}>
        <Text variant="footnote" color="muted">
          {item.orgName} · {item.jobTitle}
        </Text>
        <Text variant="title3" accessibilityRole="header">
          {item.question}
        </Text>
        {item.reason ? (
          <HStack gap={6} style={{ alignItems: "flex-start" }}>
            <Sparkles size={14} color={colors.intelligence} style={{ marginTop: 2 }} />
            <Text variant="footnote" color="intelligenceText" style={{ flex: 1 }}>
              Why they&apos;re asking: {item.reason}
            </Text>
          </HStack>
        ) : null}
        <Text variant="caption" color={item.overdue ? "dangerFg" : "muted"}>
          {item.overdue ? "Overdue" : `Please answer by ${formatDate(item.dueAt)}`}
        </Text>
      </VStack>

      {error ? <Banner tone="danger" body={error} /> : null}

      {item.answerType === "yes_no" ? (
        <HStack>
          <View style={{ flex: 1 }}>
            <Button label="Yes" variant={value === true ? "primary" : "secondary"} onPress={() => setValue(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="No" variant={value === false ? "primary" : "secondary"} onPress={() => setValue(false)} />
          </View>
        </HStack>
      ) : item.answerType === "choice" ? (
        <HStack wrap>
          {(item.options ?? []).map((o) => (
            <Chip key={o} label={o} selected={value === o} onPress={() => setValue(o)} />
          ))}
        </HStack>
      ) : (
        <TextField
          label={numeric ? (item.answerType === "money" ? "Amount" : "Number") : item.answerType === "date" ? "Date (YYYY-MM-DD)" : "Your answer"}
          value={text}
          onChangeText={setText}
          keyboardType={numeric ? "decimal-pad" : item.answerType === "date" ? "numbers-and-punctuation" : "default"}
          multiline={item.answerType === "text"}
          maxLength={1000}
          autoFocus
          error={dateInvalid ? "Use the format YYYY-MM-DD." : null}
        />
      )}

      <Button label="Send answer" disabled={current === null || dateInvalid} loading={answer.isPending} onPress={() => current !== null && answer.mutate(current)} />
      <Text variant="footnote" color="muted" center>
        Your answer is saved as information you confirmed and the employer sees your updated compatibility straight away.
      </Text>
      <Button
        label="I'd rather not answer"
        variant="plain"
        loading={decline.isPending}
        onPress={() =>
          Alert.alert("Skip this question?", "The employer will review your application with the information they already have.", [
            { text: "Cancel", style: "cancel" },
            { text: "Skip question", onPress: () => decline.mutate() },
          ])
        }
      />
    </Screen>
  );
}
