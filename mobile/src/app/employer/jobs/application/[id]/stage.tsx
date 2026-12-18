import type { PipelineStage } from "@domain/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Check, Lock } from "lucide-react-native";
import { useState } from "react";
import { Alert, Pressable, StyleSheet } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useApplicationDetail } from "@/api/queries";
import { Banner, Button, Screen, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { haptic } from "@/lib/haptics";
import { radius, space, useTheme } from "@/theme";

export default function MoveStage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const query = useApplicationDetail(id);
  const queryClient = useQueryClient();
  const toast = useToast();
  const [stage, setStage] = useState<PipelineStage | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const move = useMutation({
    mutationFn: () => api.post(`/employer/applications/${encodeURIComponent(id)}/stage`, { stage, note: note.trim() || undefined }),
    onSuccess: async () => {
      const label = query.data?.stages.find((s) => s.id === stage)?.label ?? "the new stage";
      toast.success(`Moved to ${label}.`);
      await queryClient.invalidateQueries({ queryKey: keys.employer.all });
      router.back();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  if (!query.data) {
    return (
      <Screen>
        <SkeletonList rows={2} />
      </Screen>
    );
  }
  const a = query.data;
  const target = a.stages.find((s) => s.id === stage);

  return (
    <Screen>
      <Text variant="subhead" color="muted">
        {a.candidate.name} is in {a.stageLabel}. Choose where to move them.
      </Text>
      {error ? <Banner tone="danger" body={error} /> : null}
      <VStack gap={space.sm}>
        {a.stages.map((s) => {
          const current = s.id === a.stage;
          const on = s.id === stage;
          const disabled = current || !s.allowed;
          return (
            <Pressable
              key={s.id}
              disabled={disabled}
              onPress={() => {
                haptic.tap();
                setStage(s.id);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              accessibilityLabel={`${s.label}${current ? ", current stage" : !s.allowed ? ", needs recruiter permission" : ""}`}
              style={[styles.option, { backgroundColor: on ? colors.primarySoft : colors.surface, borderColor: on ? colors.primary : colors.border, opacity: disabled ? 0.55 : 1 }]}
            >
              <Text variant="body" weight={on ? "600" : "400"} style={{ flex: 1 }}>
                {s.label}
              </Text>
              {current ? (
                <Text variant="footnote" color="muted">
                  Current
                </Text>
              ) : !s.allowed ? (
                <Lock size={16} color={colors.muted} />
              ) : on ? (
                <Check size={18} color={colors.primary} />
              ) : null}
            </Pressable>
          );
        })}
      </VStack>
      {a.stages.some((s) => !s.allowed) ? (
        <Text variant="footnote" color="muted">
          Locked stages (like offer or hire) need a recruiter or owner.
        </Text>
      ) : null}
      <TextField label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={500} placeholder="Visible to your team in the stage history" />
      <Button
        label={target ? `Move to ${target.label}` : "Choose a stage"}
        disabled={!target}
        loading={move.isPending}
        onPress={() => {
          if (!target) return;
          if (!target.sensitive && target.id !== "closed") return move.mutate();
          haptic.warning();
          Alert.alert(`Move to ${target.label}?`, target.id === "closed" ? "This closes the application. The candidate will see it's no longer progressing." : "This is a significant step for the candidate. Please confirm.", [
            { text: "Cancel", style: "cancel" },
            { text: `Move to ${target.label}`, style: target.id === "closed" ? "destructive" : "default", onPress: () => move.mutate() },
          ]);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, minHeight: 50, borderRadius: radius.md, borderWidth: 1 },
});