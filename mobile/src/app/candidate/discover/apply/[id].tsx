import { Alert } from "react-native";
import { openWeb } from "@/lib/web";
import type { ApplyResponse } from "@contracts";
import type { AnswerValue } from "@domain/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, ApiError, errorMessage } from "@/api/client";
import { keys, useCandidateJob } from "@/api/queries";
import { QuestionField } from "@/components/candidate/question-field";
import { Banner, Button, Card, ErrorState, Screen, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { pluralise } from "@/lib/format";
import { isBlank, visibleQuestions } from "@/lib/questions";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

export default function Apply() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useCandidateJob(id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [edits, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const answers = useMemo(() => ({ ...query.data?.prefill, ...edits }), [query.data, edits]);

  const questions = useMemo(() => (query.data ? visibleQuestions(query.data.questions, answers) : []), [query.data, answers]);
  const needsFile = questions.some((q) => q.type === "file" && q.required);
  const missingRequired = questions.filter((q) => q.required && q.type !== "file" && isBlank(answers[q.id]));

  const submit = useMutation({
    mutationFn: () => {
      // Only answers to currently visible questions are sent; the server applies the same rule.
      const visible = Object.fromEntries(questions.filter((q) => q.type !== "file" && answers[q.id] !== undefined).map((q) => [q.id, answers[q.id]]));
      return api.post<ApplyResponse>(`/candidate/jobs/${encodeURIComponent(id)}/apply`, { answers: visible });
    },
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: keys.candidate.all });
      if (res.bookingPath) {
        const path = res.bookingPath;
        Alert.alert(t("You're shortlisted!"), "You meet everything this employer is looking for. Pick an interview time now while places are free.", [
          { text: t("Later"), style: "cancel", onPress: () => router.back() },
          { text: t("Book my interview"), onPress: () => void openWeb(path).finally(() => router.back()) },
        ]);
        return;
      }
      toast.success(res.questionsAsked ? `Application sent. ${pluralise(res.questionsAsked, "follow-up question")} may arrive in your Inbox.` : t("Application sent."));
      router.back();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(errorMessage(err));
    },
  });

  if (query.isPending) {
    return (
      <Screen>
        <SkeletonList rows={3} />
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
  const { job, canApply, closedReason } = query.data;

  return (
    <Screen>
      <VStack gap={4}>
        <Text variant="title3" accessibilityRole="header">
          {job.title}
        </Text>
        <Text variant="subhead" color="muted">
          {job.orgName}
        </Text>
      </VStack>
      <Banner
        tone="intelligence"
        icon={ShieldCheck}
        title={t("Your profile is shared with this employer")}
        body={t("They'll see your name, contact details, experience and the answers below. Questions marked * are required. Some questions appear based on earlier answers.")}
      />
      {!canApply ? <Banner tone="neutral" title={t("You can't apply to this role")} body={closedReason ?? "You've already applied."} /> : null}
      {formError ? <Banner tone="danger" title={t("Check your answers")} body={formError} /> : null}

      {questions.length ? (
        <Card>
          <VStack gap={space.xl}>
            {questions.map((q) => (
              <QuestionField
                key={q.id}
                question={q}
                value={answers[q.id]}
                error={errors[q.id]}
                onChange={(v) => {
                  setAnswers((a) => ({ ...a, [q.id]: v }));
                  if (errors[q.id])
                    setErrors((e) => {
                      const next = { ...e };
                      delete next[q.id];
                      return next;
                    });
                }}
              />
            ))}
          </VStack>
        </Card>
      ) : (
        <Text variant="subhead" color="muted">{t("This employer has no extra questions. Your profile will be sent as your application.")}</Text>
      )}

      {needsFile ? <Banner tone="warning" title={t("This employer needs a file")} body={t("Attach your resume by applying on the web. File uploads aren't available in the app yet.")} /> : null}
      <Button
        label={missingRequired.length ? `Answer ${pluralise(missingRequired.length, "required question")}` : t("Send application")}
        disabled={!canApply || needsFile || missingRequired.length > 0}
        loading={submit.isPending}
        onPress={() => {
          setFormError(null);
          submit.mutate();
        }}
      />
      <Text variant="footnote" color="muted" center>
        A person at {job.orgName} reviews every application. Matching highlights evidence; it never rejects anyone automatically.
      </Text>
    </Screen>
  );
}
