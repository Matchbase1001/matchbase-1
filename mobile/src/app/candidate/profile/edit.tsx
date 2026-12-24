import type { CandidateProfile, UpdateProfileRequest } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { api, ApiError, errorMessage } from "@/api/client";
import { keys, useProfile } from "@/api/queries";
import { Banner, Button, Card, ErrorState, Screen, SegmentedControl, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";


type Lang = { name: string; level: "basic" | "conversational" | "fluent" | "native" };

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
  const [langs, setLangs] = useState<Lang[]>(p.languages ?? []);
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
        languages: langs.filter((l) => l.name.trim()).map((l) => ({ name: l.name.trim(), level: l.level })),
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
          <Text variant="subhead" weight="600">
            Languages
          </Text>
          {langs.map((l, i) => (
            <VStack key={i} gap={6}>
              <TextField label={`Language ${i + 1}`} value={l.name} placeholder="e.g. Korean" onChangeText={(v) => setLangs(langs.map((x, j) => (j === i ? { ...x, name: v } : x)))} />
              <SegmentedControl<Lang["level"]>
                accessibilityLabel={`How well you speak ${l.name || "this language"}`}
                value={l.level}
                onChange={(v) => setLangs(langs.map((x, j) => (j === i ? { ...x, level: v } : x)))}
                segments={[
                  { value: "basic", label: "Basic" },
                  { value: "conversational", label: "Conversational" },
                  { value: "fluent", label: "Fluent" },
                  { value: "native", label: "Native" },
                ]}
              />
              <Button label="Remove" variant="plain" size="small" onPress={() => setLangs(langs.filter((_, j) => j !== i))} />
            </VStack>
          ))}
          <Button label="Add a language" variant="secondary" size="small" onPress={() => setLangs([...langs, { name: "", level: "conversational" }])} />
        </VStack>
      </Card>
      <Text variant="footnote" color="muted">
        Your contact details, job search status, work rights, location, experience, qualifications and documents can be edited on the web. Edits here are marked as self-reported.
      </Text>
      <Button label="Save profile" loading={save.isPending} onPress={() => save.mutate()} />
    </Screen>
  );
}
