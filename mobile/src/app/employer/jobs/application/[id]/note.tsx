import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { api, errorMessage } from "@/api/client";
import { keys } from "@/api/queries";
import { Banner, Button, Screen, Text, TextField, useToast } from "@/components/ui";

export default function AddNote() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post<{ message?: string }>(`/employer/applications/${encodeURIComponent(id)}/notes`, { body: body.trim() }),
    onSuccess: async (res) => {
      toast.success(res.message ?? "Note added.");
      await queryClient.invalidateQueries({ queryKey: keys.employer.application(id) });
      router.back();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Screen>
      {error ? <Banner tone="danger" body={error} /> : null}
      <TextField label="Note" value={body} onChangeText={setBody} multiline autoFocus maxLength={2000} placeholder="What should your team know?" />
      <Text variant="footnote" color="muted">
        Notes are private to your organisation. Keep them about job-related evidence.
      </Text>
      <Button label="Add note" disabled={!body.trim()} loading={save.isPending} onPress={() => save.mutate()} />
    </Screen>
  );
}
