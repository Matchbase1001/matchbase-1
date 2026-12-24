import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { MapPin, Rocket, Save } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { useJobForm, useLocationSearch, type JobDetails, type JobForm } from "@/api/jobs-create";
import { Banner, Button, Card, Chip, ChipBar, ErrorState, HStack, Screen, Section, SegmentedControl, SkeletonList, Stepper, SwitchRow, Text, TextField, useToast, VStack } from "@/components/ui";
import { useDebounced } from "@/lib/hooks";
import { space, useTheme } from "@/theme";

type Priority = "must" | "top" | "high" | "nice";
type Pick = { templateKey: string; priority: Priority; label: string; min?: number };
const PRIORITIES: { value: Priority; label: string; weight: number }[] = [
  { value: "must", label: "Must have", weight: 0 },
  { value: "top", label: "Top", weight: 60 },
  { value: "high", label: "Important", weight: 30 },
  { value: "nice", label: "Nice", weight: 10 },
];
const weightOf = (p: Priority) => PRIORITIES.find((x) => x.value === p)!.weight;

/** DD/MM/YYYY ↔ YYYY-MM-DD. */
function toIso(au: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(au.trim());
  if (!m) return "";
  return `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
}

export default function NewJobScreen() {
  const query = useJobForm();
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
  return <JobEditor form={query.data} />;
}

function JobEditor({ form }: { form: JobForm }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const [details, setDetails] = useState<JobDetails>(() => ({ ...form.defaults, locationLabel: "" }));
  const [presetKey, setPresetKey] = useState<string | null>(null);
  const [picks, setPicks] = useState<Pick[]>(() =>
    form.templates.filter((t) => t.key === "work_rights").map((t) => ({ templateKey: t.key, priority: (t.defaultKind === "essential" ? "must" : "high") as Priority, label: t.defaultLabel })),
  );
  const shares = (() => {
    const prefs = picks.filter((p) => p.priority !== "must");
    const total = prefs.reduce((t, p) => t + weightOf(p.priority), 0);
    return total ? prefs.map((p) => ({ label: p.label, percent: Math.round((weightOf(p.priority) / total) * 100) })).sort((a, b) => b.percent - a.percent) : [];
  })();
  const musts = picks.filter((p) => p.priority === "must").length;
  const [locQuery, setLocQuery] = useState("");
  const debounced = useDebounced(locQuery, 250);
  const matches = useLocationSearch(debounced);
  const [startText, setStartText] = useState("");
  const [deadlineText, setDeadlineText] = useState("");
  const set = <K extends keyof JobDetails>(k: K, v: JobDetails[K]) => setDetails((d) => ({ ...d, [k]: v }));

  const save = useMutation({
    mutationFn: (publish: boolean) =>
      api.post<{ jobId: string }>("/employer/jobs", {
        details: { ...details, startDate: details.includeStartDate ? toIso(startText) : "", deadline: details.includeDeadline ? toIso(deadlineText) : "" },
        presetKey: presetKey ?? undefined,
        requirements: presetKey ? [] : picks,
        publish,
      }),
    onSuccess: (r, publish) => {
      toast.success(publish ? "Job published" : "Draft saved");
      void qc.invalidateQueries({ queryKey: ["employer"] });
      router.replace(`/employer/jobs/${r.jobId}`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const problems: string[] = [];
  if (details.title.trim().length < 3) problems.push("Enter a job title.");
  if (details.description.trim().length < 20) problems.push("Describe the role in at least 20 characters.");
  if (!/\b\d{4}\b/.test(details.locationLabel)) problems.push("Choose the job's suburb.");
  if (!details.employmentTypes.length) problems.push("Choose at least one employment type.");
  if (details.includePay && details.salaryMin === "" && details.salaryMax === "") problems.push("Enter the pay, or turn off Show pay.");
  if (details.includeStartDate && !toIso(startText)) problems.push("Enter the start date as DD/MM/YYYY.");
  if (details.includeDeadline && !toIso(deadlineText)) problems.push("Enter the closing date as DD/MM/YYYY.");
  if (!presetKey && !picks.length) problems.push("Add at least one requirement.");
  const togglePick = (key: string) =>
    setPicks((list) => {
      if (list.some((p) => p.templateKey === key)) return list.filter((p) => p.templateKey !== key);
      const t = form.templates.find((x) => x.key === key)!;
      return [...list, { templateKey: key, priority: (t.defaultKind === "essential" ? "must" : "high") as Priority, label: t.defaultLabel, min: t.key === "experience" ? 1 : undefined }];
    });

  return (
    <Screen>
      <VStack gap={space.lg}>
        {form.presets.length ? (
          <Section title="Start from" footer="A setup fills in the details and requirements. You can still change the details.">
            <ChipBar>
              <Chip
                label="Blank job"
                selected={!presetKey}
                onPress={() => {
                  setPresetKey(null);
                  setDetails({ ...form.defaults, locationLabel: "" });
                }}
              />
              {form.presets.map((p) => (
                <Chip
                  key={p.key}
                  label={p.label}
                  selected={presetKey === p.key}
                  onPress={() => {
                    setPresetKey(p.key);
                    setDetails(p.details);
                    setStartText(p.details.startDate ? p.details.startDate.split("-").reverse().join("/") : "");
                    setDeadlineText(p.details.deadline ? p.details.deadline.split("-").reverse().join("/") : "");
                  }}
                />
              ))}
            </ChipBar>
            {presetKey ? (
              <Banner
                tone="primary"
                body={`${form.presets.find((p) => p.key === presetKey)?.description ?? ""} Includes ${form.presets.find((p) => p.key === presetKey)?.requirementCount ?? 0} requirements.`}
              />
            ) : null}
          </Section>
        ) : null}

        <Section title="Job details">
          <Card>
            <VStack gap={space.md}>
              <TextField label="Job title" value={details.title} onChangeText={(v) => set("title", v)} maxLength={120} placeholder="e.g. Retail Assistant" />
              <Text variant="subhead" weight="600">
                Industry
              </Text>
              <ChipBar>
                {form.industries.map((i) => (
                  <Chip key={i} label={i} selected={details.industry === i} onPress={() => set("industry", i)} />
                ))}
              </ChipBar>
              <Text variant="subhead" weight="600">
                Employment type
              </Text>
              <ChipBar>
                {form.employmentTypes.map((t) => (
                  <Chip
                    key={t.value}
                    label={t.label}
                    selected={details.employmentTypes.includes(t.value)}
                    onPress={() => set("employmentTypes", details.employmentTypes.includes(t.value) ? details.employmentTypes.filter((x) => x !== t.value) : [...details.employmentTypes, t.value])}
                  />
                ))}
              </ChipBar>
              <SegmentedControl<JobDetails["arrangement"]>
                accessibilityLabel="Work arrangement"
                value={details.arrangement}
                onChange={(v) => set("arrangement", v)}
                segments={[
                  { value: "onsite", label: "On site" },
                  { value: "hybrid", label: "Hybrid" },
                  { value: "remote", label: "Remote" },
                ]}
              />
              <TextField
                label="Description"
                multiline
                value={details.description}
                onChangeText={(v) => set("description", v)}
                maxLength={8000}
                placeholder="What the job is, the hours and what you're looking for"
              />
            </VStack>
          </Card>
        </Section>

        <Section title="Location">
          <Card>
            <VStack gap={space.sm}>
              {/\b\d{4}\b/.test(details.locationLabel) ? (
                <HStack gap={space.xs} style={{ alignItems: "center" }}>
                  <MapPin size={16} color={colors.primary} />
                  <Text variant="headline">{details.locationLabel}</Text>
                </HStack>
              ) : null}
              <TextField label="Suburb or postcode" value={locQuery} onChangeText={setLocQuery} placeholder="e.g. Carlton or 3053" autoCorrect={false} />
              {(matches.data?.matches ?? []).map((m) => (
                <Pressable
                  key={m.label}
                  accessibilityRole="button"
                  onPress={() => {
                    setDetails((d) => ({ ...d, locationLabel: m.label, city: m.city, lat: m.lat, lng: m.lng, country: "Australia" }));
                    setLocQuery("");
                  }}
                  style={{ paddingVertical: space.sm }}
                >
                  <Text>
                    {m.label} · {m.city} {m.state}
                  </Text>
                </Pressable>
              ))}
              {debounced.trim().length >= 2 && matches.data && !matches.data.matches.length ? <Text color="muted">No suburb found. Try a postcode.</Text> : null}
            </VStack>
          </Card>
        </Section>

        <Section title="Pay, hours and dates">
          <Card>
            <VStack gap={space.sm}>
              <SwitchRow title="Show pay" value={details.includePay} onValueChange={(v) => set("includePay", v)} />
              {details.includePay ? (
                <>
                  <HStack gap={space.sm}>
                    <View style={{ flex: 1 }}>
                      <TextField label="From ($)" keyboardType="decimal-pad" value={String(details.salaryMin ?? "")} onChangeText={(v) => set("salaryMin", v)} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <TextField label="To ($)" keyboardType="decimal-pad" value={String(details.salaryMax ?? "")} onChangeText={(v) => set("salaryMax", v)} />
                    </View>
                  </HStack>
                  <SegmentedControl<JobDetails["period"]>
                    accessibilityLabel="Pay per"
                    value={details.period}
                    onChange={(v) => set("period", v)}
                    segments={[
                      { value: "hour", label: "Hour" },
                      { value: "week", label: "Week" },
                      { value: "year", label: "Year" },
                    ]}
                  />
                </>
              ) : null}
              <SwitchRow title="Show hours per week" value={details.includeHours} onValueChange={(v) => set("includeHours", v)} />
              {details.includeHours ? (
                <HStack gap={space.sm}>
                  <View style={{ flex: 1 }}>
                    <TextField label="Min hours" keyboardType="number-pad" value={String(details.hoursMin ?? "")} onChangeText={(v) => set("hoursMin", v)} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TextField label="Max hours" keyboardType="number-pad" value={String(details.hoursMax ?? "")} onChangeText={(v) => set("hoursMax", v)} />
                  </View>
                </HStack>
              ) : null}
              <SwitchRow title="Start date" value={details.includeStartDate} onValueChange={(v) => set("includeStartDate", v)} />
              {details.includeStartDate ? <TextField label="Start date (DD/MM/YYYY)" value={startText} onChangeText={setStartText} keyboardType="numbers-and-punctuation" /> : null}
              <SwitchRow title="Applications close" value={details.includeDeadline} onValueChange={(v) => set("includeDeadline", v)} />
              {details.includeDeadline ? <TextField label="Closing date (DD/MM/YYYY)" value={deadlineText} onChangeText={setDeadlineText} keyboardType="numbers-and-punctuation" /> : null}
            </VStack>
          </Card>
        </Section>

        {!presetKey ? (
          <Section
            title="Requirements and priorities"
            footer="Must have: the minimum to be considered (an unknown answer gets a question, never an automatic rejection). Top, Important and Nice set how much each one counts in the applicant's score out of 100. Fine-tune on the website."
          >
            {shares.length ? (
              <Card>
                <VStack gap={4}>
                  <Text variant="subhead" weight="600">
                    How applicants are scored
                  </Text>
                  {shares.map((x) => (
                    <Text key={x.label} variant="footnote" color="muted">{`${x.percent}% · ${x.label}`}</Text>
                  ))}
                  {musts ? <Text variant="footnote" color="muted">{`Plus ${musts} must-have${musts === 1 ? "" : "s"} checked first`}</Text> : null}
                </VStack>
              </Card>
            ) : null}
            {form.templates.map((t) => {
              const pick = picks.find((p) => p.templateKey === t.key);
              const payMissing = t.needsPay && (!details.includePay || details.salaryMin === "" || details.salaryMax === "");
              return (
                <Card key={t.key}>
                  <VStack gap={space.sm}>
                    <SwitchRow
                      title={t.label}
                      subtitle={payMissing ? "Add pay above to use this" : t.description}
                      value={Boolean(pick)}
                      disabled={payMissing && !pick}
                      onValueChange={() => togglePick(t.key)}
                    />
                    {pick ? (
                      <>
                        <SegmentedControl<Priority>
                          accessibilityLabel={`${t.label}: how much it matters`}
                          value={pick.priority}
                          onChange={(v) => setPicks((l) => l.map((p) => (p.templateKey === t.key ? { ...p, priority: v } : p)))}
                          segments={PRIORITIES.map((x) => ({ value: x.value, label: x.label }))}
                        />
                        <TextField
                          label="Shown to applicants as"
                          value={pick.label}
                          maxLength={160}
                          onChangeText={(v) => setPicks((l) => l.map((p) => (p.templateKey === t.key ? { ...p, label: v } : p)))}
                        />
                        {t.key === "experience" ? (
                          <Stepper
                            label="At least"
                            value={pick.min ?? 1}
                            onChange={(v) => setPicks((l) => l.map((p) => (p.templateKey === t.key ? { ...p, min: v } : p)))}
                            min={0}
                            max={20}
                            step={1}
                            format={(v) => `${v} year${v === 1 ? "" : "s"}`}
                          />
                        ) : null}
                      </>
                    ) : null}
                  </VStack>
                </Card>
              );
            })}
          </Section>
        ) : null}

        {problems.length ? <Banner tone="warning" title="Before publishing" body={problems.join("\n")} /> : null}
        <Button label="Save as draft" variant="secondary" icon={Save} loading={save.isPending && save.variables === false} disabled={save.isPending} onPress={() => save.mutate(false)} />
        {form.canPublish ? (
          <Button label="Publish job" icon={Rocket} loading={save.isPending && save.variables === true} disabled={save.isPending || problems.length > 0} onPress={() => save.mutate(true)} />
        ) : (
          <Text color="muted" variant="footnote">
            Your role can save drafts. An owner or admin publishes them.
          </Text>
        )}
      </VStack>
    </Screen>
  );
}
