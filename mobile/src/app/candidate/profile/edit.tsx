import type { CandidateProfile, UpdateProfileRequest } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { api, ApiError, errorMessage } from "@/api/client";
import { keys, useProfile } from "@/api/queries";
import { Banner, Button, Card, ErrorState, Screen, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";


export default function EditProfile() {
  const query = useProfile();
  if (query.isError) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      </Screen>
    );
  }
  if (!query.data) {
    return (
      <Screen>
        <SkeletonList rows={2} />
      </Screen>
    );
  }
  return <ProfileForm profile={query.data} />;
}

function ProfileForm({ profile: p }: { profile: CandidateProfile }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ fullName: p.fullName, headline: p.headline, summary: p.summary, skills: p.skills.join(", ") });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      // The app edits these basics; contact details, search status and work rights are changed on the web.
      const body: UpdateProfileRequest = {
        fullName: form.fullName,
        headline: form.headline,
        summary: form.summary,
        skills: form.skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      };
      return api.patch<CandidateProfile>("/candidate/profile", body);
    },
    onSuccess: async (profile) => {
      queryClient.setQueryData(keys.candidate.profile, profile);
      await queryClient.invalidateQueries({ queryKey: keys.candidate.all });
      toast.success("Profile saved.");
      router.back();
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(errorMessage(err));
    },
  });

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm({ ...form, [k]: v });

  return (
    <Screen>
      {formError ? <Banner tone="danger" title="Couldn't save" body={formError} /> : null}
      <Card>
        <VStack gap={space.lg}>
          <TextField label="Full name" value={form.fullName} onChangeText={(v) => set("fullName", v)} autoComplete="name" textContentType="name" error={errors.fullName} />
          <TextField label="Headline" value={form.headline} onChangeText={(v) => set("headline", v)} maxLength={140} error={errors.headline} />
          <TextField label="Summary" value={form.summary} onChangeText={(v) => set("summary", v)} multiline maxLength={2000} error={errors.summary} />
          <TextField label="Skills" help="Separate skills with commas." value={form.skills} onChangeText={(v) => set("skills", v)} autoCapitalize="none" error={errors.skills} />
        </VStack>
      </Card>
      <Text variant="footnote" color="muted">
        Your contact details, job search status, work rights, location, experience, qualifications and documents can be edited on the web. Edits here are marked as self-reported.
      </Text>
      <Button label="Save profile" loading={save.isPending} onPress={() => save.mutate()} />
    </Screen>
  );
}
