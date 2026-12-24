import type { EmployerApplicationDetail } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { ArrowRightLeft, CalendarClock, FlaskConical, Mail, MessageCircleQuestionMark, Phone, Sparkles, StickyNote, Star } from "lucide-react-native";
import { ActionSheetIOS, Alert, Linking, Platform, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useApplicationDetail } from "@/api/queries";
import { preferenceText } from "@/components/employer/application-card";
import { Badge, Banner, Button, Card, ErrorState, HStack, ListRow, Screen, Section, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { CRITERION_TONE, ESSENTIAL_TONE, formatDate, formatDateTime, relativeTime } from "@/lib/format";
import { space, useTheme } from "@/theme";

export default function ApplicationDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useApplicationDetail(id);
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
  return <Detail a={query.data} refetch={() => query.refetch()} />;
}

function Detail({ a, refetch }: { a: EmployerApplicationDetail; refetch: () => Promise<unknown> }) {
  const { colors } = useTheme();
  const base = `/employer/jobs/application/${a.id}`;
  const unasked = a.missing.filter((m) => !m.alreadyAsked);
  const shortlist = useShortlist(a);

  return (
    <Screen onRefresh={refetch}>
      <Stack.Screen options={{ title: a.candidate.name }} />
      <VStack gap={4}>
        <HStack wrap>
          <Text variant="title2" accessibilityRole="header">
            {a.candidate.name}
          </Text>
          {a.candidate.isDemo ? <Badge label="Demo" tone="warning" icon={FlaskConical} /> : null}
        </HStack>
        <Text variant="subhead" color="muted">
          {[a.candidate.headline, a.candidate.location].filter(Boolean).join(" · ")}
        </Text>
        <Text variant="footnote" color="muted">
          {a.jobTitle} · {a.sourceLabel} · Applied {formatDate(a.appliedAt)}
        </Text>
        <HStack wrap style={{ marginTop: space.xs }}>
          <Badge label={a.stageLabel} tone="primary" icon={ArrowRightLeft} />
          {a.markedForReview ? <Badge label="Marked for review" tone="primary" /> : null}
        </HStack>
      </VStack>

      <Card>
        <HStack>
          <Sparkles size={18} color={colors.intelligence} />
          <Text variant="headline" style={{ flex: 1 }} accessibilityRole="header">
            Compatibility
          </Text>
        </HStack>
        <HStack wrap>
          <Badge label={a.match.essentialLabel} tone={ESSENTIAL_TONE[a.match.essential]} />
          <Text variant="subhead" color="intelligenceText" weight="600">
            {preferenceText(a.match.preferenceScore, a.match.preferenceCoverage)}
          </Text>
        </HStack>
        <Text variant="subhead">{a.match.summary}</Text>
        {a.match.brief ? (
          <Card>
            <VStack gap={space.sm}>
              <Text variant="subhead" weight="600">
                Screening brief
              </Text>
              <Text variant="footnote">{a.match.brief.why[0]}</Text>
              <Text variant="footnote" color="muted">
                {a.match.brief.why[1]}
              </Text>
              <Text variant="footnote" weight="600">
                Ask in the interview
              </Text>
              {a.match.brief.questions.map((q, i) => (
                <Text key={q} variant="footnote">{`${i + 1}. ${q}`}</Text>
              ))}
            </VStack>
          </Card>
        ) : null}
        {a.match.compromises.length ? (
          <VStack gap={2}>
            {a.match.compromises.map((c, i) => (
              <Text key={i} variant="footnote" color="muted">
                • {c}
              </Text>
            ))}
          </VStack>
        ) : null}
        <Text variant="caption" color="muted">
          Requirements v{a.match.requirementsVersion}. Assists your review; it never rejects anyone and ignores names, photos and protected characteristics.
        </Text>
      </Card>

      {a.override ? <Banner tone="neutral" title={`Reviewer decision: ${a.override.decision}`} body={`${a.override.reason} — ${a.override.by}, ${formatDate(a.override.at)}`} /> : null}

      <VStack gap={space.sm}>
        {a.can.sendClarifications && unasked.length ? (
          <Button label={`Ask about ${unasked.length} unknown${unasked.length === 1 ? "" : "s"}`} icon={MessageCircleQuestionMark} onPress={() => router.push(`${base}/clarify`)} />
        ) : null}
        <HStack>
          {a.can.moveStage ? (
            <View style={{ flex: 1 }}>
              <Button label="Move stage" variant="secondary" icon={ArrowRightLeft} onPress={() => router.push(`${base}/stage`)} />
            </View>
          ) : null}
          {a.can.shortlist ? (
            <View style={{ flex: 1 }}>
              <Button label="Shortlist" variant="secondary" icon={Star} loading={shortlist.isPending} onPress={shortlist.choose} />
            </View>
          ) : null}
        </HStack>
        <HStack>
          {a.can.manageInterviews ? (
            <View style={{ flex: 1 }}>
              <Button label="Interview" variant="secondary" icon={CalendarClock} onPress={() => router.push(`${base}/schedule`)} />
            </View>
          ) : null}
          {a.can.writeNotes ? (
            <View style={{ flex: 1 }}>
              <Button label="Note" variant="secondary" icon={StickyNote} onPress={() => router.push(`${base}/note`)} />
            </View>
          ) : null}
        </HStack>
      </VStack>

      <Section title="Criteria" footer="Tap a criterion to see the evidence and how it was scored.">
        {a.match.criteria.map((c) => (
          <ListRow key={c.requirementId} title={c.label} subtitle={`${c.kind === "essential" ? "Essential" : `Preferred · weight ${c.weight}`}${c.evidence ? ` · ${c.evidence.sourceLabel}` : ""}`} onPress={() => router.push(`${base}/criterion?req=${encodeURIComponent(c.requirementId)}`)}>
            <Badge label={c.statusLabel} tone={CRITERION_TONE[c.status]} />
          </ListRow>
        ))}
      </Section>

      {a.missing.length ? (
        <Section title="Unknown information" footer={`Up to ${a.clarificationAllowance} more questions can be sent to this candidate this week.`}>
          {a.missing.map((m) => (
            <ListRow key={m.key} title={m.question} subtitle={m.reason}>
              <Badge label={m.alreadyAsked ? "Question sent" : "Not asked yet"} tone={m.alreadyAsked ? "primary" : "neutral"} />
            </ListRow>
          ))}
        </Section>
      ) : null}

      {a.clarifications.length ? (
        <Section title="Questions and answers">
          {a.clarifications.map((c) => (
            <ListRow key={c.id} title={c.question} subtitle={c.answer ? `Answer: ${c.answer}${c.answeredAt ? ` · ${relativeTime(c.answeredAt)}` : ""}` : `Asked by ${c.askedBy} · due ${formatDate(c.dueAt)}`}>
              <HStack wrap>
                <Badge label={c.status === "pending" ? "Waiting" : c.status === "answered" ? "Answered" : c.status} tone={c.status === "answered" ? "positive" : c.status === "pending" ? "warning" : "neutral"} />
                {c.outcomeChange ? <Badge label={`${c.outcomeChange.beforeLabel} → ${c.outcomeChange.afterLabel}`} tone="intelligence" /> : null}
              </HStack>
            </ListRow>
          ))}
        </Section>
      ) : null}

      {a.interviews.length ? (
        <Section title="Interviews">
          {a.interviews.map((i) => (
            <ListRow key={i.id} title={formatDateTime(i.scheduledAt, i.timezone)} subtitle={`${i.formatLabel} · ${i.durationMinutes} min · ${i.location}`}>
              <Badge label={i.statusLabel} tone={i.status === "confirmed" ? "positive" : i.status === "reschedule_requested" ? "warning" : "primary"} />
            </ListRow>
          ))}
        </Section>
      ) : null}

      {a.notes.length ? (
        <Section title="Team notes">
          {a.notes.map((n) => (
            <ListRow key={n.id} title={n.body} subtitle={`${n.author} · ${relativeTime(n.at)}`} />
          ))}
        </Section>
      ) : null}

      <Section title="Contact" footer="Shared with your organisation because the candidate applied.">
        <ListRow title={a.candidate.email} icon={Mail} onPress={() => Linking.openURL(`mailto:${a.candidate.email}`)} accessibilityHint="Opens your email app" />
        {a.candidate.phone ? <ListRow title={a.candidate.phone} icon={Phone} onPress={() => Linking.openURL(`tel:${a.candidate.phone}`)} accessibilityHint="Calls this number" /> : null}
      </Section>

      <Section title="Stage history">
        {a.history.map((h, i) => (
          <ListRow key={i} title={h.label} subtitle={`${h.by} · ${formatDate(h.at)}${h.note ? ` · ${h.note}` : ""}`} />
        ))}
      </Section>
    </Screen>
  );
}

function useShortlist(a: EmployerApplicationDetail) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (body: { shortlistId?: string; newName?: string }) => api.post<{ message?: string }>(`/employer/applications/${encodeURIComponent(a.id)}/shortlist`, body),
    onSuccess: (res) => {
      toast.success(res.message ?? "Added to shortlist.");
      return queryClient.invalidateQueries({ queryKey: keys.employer.all });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const choose = () => {
    const names = a.shortlists.map((s) => s.name);
    const newName = `${a.jobTitle} shortlist`;
    const options = [...names, names.length ? "New shortlist" : `Create "${newName}"`, "Cancel"];
    const pick = (i: number) => {
      if (i < a.shortlists.length) mutation.mutate({ shortlistId: a.shortlists[i].id });
      else if (i === a.shortlists.length) mutation.mutate({ newName: names.includes(newName) ? `${newName} ${names.length + 1}` : newName });
    };
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions({ title: `Add ${a.candidate.name} to a shortlist`, options, cancelButtonIndex: options.length - 1 }, pick);
    } else {
      Alert.alert(`Add ${a.candidate.name} to a shortlist`, undefined, [...options.slice(0, -1).map((text, i) => ({ text, onPress: () => pick(i) })), { text: "Cancel", style: "cancel" as const }]);
    }
  };
  return { choose, isPending: mutation.isPending };
}
