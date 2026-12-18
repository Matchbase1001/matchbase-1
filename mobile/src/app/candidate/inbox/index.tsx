import type { CandidateInterviewItem, CandidateInvitationItem, ClarificationItem } from "@contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { CalendarClock, Inbox as InboxIcon, Mail, MessageCircleQuestionMark } from "lucide-react-native";
import { useState } from "react";
import { Alert, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { keys, useInbox } from "@/api/queries";
import { Badge, Banner, Button, Card, EmptyState, ErrorState, HStack, ListRow, Screen, Section, SegmentedControl, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { formatDate, formatDateTime, relativeTime } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { space, useTheme } from "@/theme";

type Tab = "questions" | "invitations" | "interviews";

export default function Inbox() {
  const query = useInbox();
  const [tab, setTab] = useState<Tab>("questions");
  const data = query.data;
  const pendingInvites = data?.invitations.filter((i) => i.status === "pending").length ?? 0;
  const actionableInterviews = data?.interviews.filter((i) => i.canRespond && i.status === "proposed").length ?? 0;

  return (
    <Screen onRefresh={() => query.refetch()}>
      <SegmentedControl
        accessibilityLabel="Inbox sections"
        value={tab}
        onChange={setTab}
        segments={[
          { value: "questions", label: "Questions", count: data?.clarifications.pending.length },
          { value: "invitations", label: "Invites", count: data ? pendingInvites : undefined },
          { value: "interviews", label: "Interviews", count: data ? actionableInterviews : undefined },
        ]}
      />
      {query.isPending ? (
        <SkeletonList rows={3} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : tab === "questions" ? (
        <Questions pending={data!.clarifications.pending} history={data!.clarifications.history} weeklyLimit={data!.clarifications.weeklyLimit} />
      ) : tab === "invitations" ? (
        <Invitations items={data!.invitations} />
      ) : (
        <Interviews items={data!.interviews} note={data!.calendarNote} />
      )}
    </Screen>
  );
}

function Questions({ pending, history, weeklyLimit }: { pending: ClarificationItem[]; history: ClarificationItem[]; weeklyLimit: number }) {
  return (
    <VStack>
      {pending.length === 0 ? (
        <EmptyState icon={MessageCircleQuestionMark} title="No questions waiting" body="When an employer needs one more detail to review your application, their question appears here." />
      ) : (
        <Section title="Waiting for you" footer={`Employers can ask you at most ${weeklyLimit} questions a week. Answering updates your application straight away.`}>
          {pending.map((c) => (
            <ListRow key={c.id} title={c.question} subtitle={`${c.orgName} · ${c.jobTitle}`} icon={MessageCircleQuestionMark} iconTone="intelligence" onPress={() => router.push(`/candidate/inbox/clarification/${c.id}`)}>
              <HStack wrap>
                <Badge label={c.overdue ? "Overdue" : `Due ${formatDate(c.dueAt)}`} tone={c.overdue ? "danger" : "warning"} />
              </HStack>
            </ListRow>
          ))}
        </Section>
      )}
      {history.length ? (
        <Section title="Answered and closed">
          {history.map((c) => (
            <ListRow key={c.id} title={c.question} subtitle={`${c.orgName} · ${c.answer ? `You said: ${c.answer}` : c.statusLabel}`}>
              <Badge label={c.statusLabel} tone={c.status === "answered" ? "positive" : "neutral"} />
            </ListRow>
          ))}
        </Section>
      ) : null}
    </VStack>
  );
}

function Invitations({ items }: { items: CandidateInvitationItem[] }) {
  if (!items.length) return <EmptyState icon={Mail} title="No invitations" body="If you turn on marketplace visibility, employers can invite you to apply. You choose whether to respond." actionLabel="Privacy settings" onAction={() => router.navigate("/candidate/profile/privacy")} />;
  return (
    <VStack gap={space.md}>
      {items.map((i) => (
        <InvitationCard key={i.id} invite={i} />
      ))}
    </VStack>
  );
}

function InvitationCard({ invite }: { invite: CandidateInvitationItem }) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState("");
  const respond = useMutation({
    mutationFn: (body: { response: "declined" | "info_requested"; message?: string }) => api.post<{ message?: string }>(`/candidate/invitations/${encodeURIComponent(invite.id)}/respond`, body),
    onSuccess: (res) => {
      toast.success(res.message ?? "Response sent.");
      setAsking(false);
      return queryClient.invalidateQueries({ queryKey: keys.candidate.inbox });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const pending = invite.status === "pending";
  return (
    <Card>
      <HStack>
        <Mail size={18} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="headline">{invite.jobTitle}</Text>
          <Text variant="subhead" color="muted">
            {invite.orgName} · {relativeTime(invite.sentAt)}
          </Text>
        </View>
      </HStack>
      <Badge label={{ pending: "Waiting for you", accepted: "Applied", declined: "Declined", info_requested: "Question sent", expired: "Expired" }[invite.status]} tone={pending ? "primary" : invite.status === "accepted" ? "positive" : "neutral"} />
      <Text variant="subhead">{invite.message}</Text>
      {invite.candidateMessage ? (
        <Text variant="footnote" color="muted">
          You replied: {invite.candidateMessage}
        </Text>
      ) : null}
      {pending ? (
        asking ? (
          <VStack gap={space.sm}>
            <TextField label="Your question" value={message} onChangeText={setMessage} multiline maxLength={1000} placeholder="e.g. Is there flexibility on start date?" />
            <HStack>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setAsking(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Send" disabled={!message.trim()} loading={respond.isPending} onPress={() => respond.mutate({ response: "info_requested", message: message.trim() })} />
              </View>
            </HStack>
          </VStack>
        ) : (
          <VStack gap={space.sm}>
            <Button label="View role and apply" onPress={() => router.push(`/candidate/discover/job/${invite.jobId}`)} accessibilityHint="Accepting an invitation means applying with your profile" />
            <HStack>
              <View style={{ flex: 1 }}>
                <Button label="Ask a question" variant="secondary" onPress={() => setAsking(true)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  label="Decline"
                  variant="destructive"
                  loading={respond.isPending}
                  onPress={() => {
                    haptic.warning();
                    Alert.alert("Decline invitation?", `${invite.orgName} will see that you declined.`, [
                      { text: "Cancel", style: "cancel" },
                      { text: "Decline", style: "destructive", onPress: () => respond.mutate({ response: "declined" }) },
                    ]);
                  }}
                />
              </View>
            </HStack>
          </VStack>
        )
      ) : null}
    </Card>
  );
}

function Interviews({ items, note }: { items: CandidateInterviewItem[]; note: string }) {
  return (
    <VStack gap={space.md}>
      <Banner tone="neutral" icon={CalendarClock} body={note} />
      {items.length === 0 ? <EmptyState icon={InboxIcon} title="No interviews yet" body="When an employer proposes an interview time, you can confirm it or ask for another time here." /> : items.map((i) => <InterviewCard key={i.id} interview={i} />)}
    </VStack>
  );
}

function InterviewCard({ interview: i }: { interview: CandidateInterviewItem }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [rescheduling, setRescheduling] = useState(false);
  const [message, setMessage] = useState("");
  const respond = useMutation({
    mutationFn: (body: { response: "confirmed" | "reschedule_requested"; message?: string }) => api.post<{ message?: string }>(`/candidate/interviews/${encodeURIComponent(i.id)}/respond`, body),
    onSuccess: (res) => {
      toast.success(res.message ?? "Response sent.");
      setRescheduling(false);
      return queryClient.invalidateQueries({ queryKey: keys.candidate.all });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const tone = i.status === "confirmed" ? "positive" : i.status === "proposed" ? "primary" : i.status === "reschedule_requested" ? "warning" : "neutral";
  return (
    <Card>
      <View style={{ gap: 2 }}>
        <Text variant="headline">{i.jobTitle}</Text>
        <Text variant="subhead" color="muted">
          {i.orgName}
        </Text>
      </View>
      <Badge label={i.statusLabel} tone={tone} />
      <Text variant="subhead" weight="600">
        {formatDateTime(i.scheduledAt, i.timezone)}
      </Text>
      <Text variant="footnote" color="muted">
        {i.formatLabel} · {i.durationMinutes} min · {i.location}
      </Text>
      {i.canRespond ? (
        rescheduling ? (
          <VStack gap={space.sm}>
            <TextField label="Times that work for you (optional)" value={message} onChangeText={setMessage} multiline maxLength={500} placeholder="e.g. Any weekday after 3 PM" />
            <HStack>
              <View style={{ flex: 1 }}>
                <Button label="Cancel" variant="secondary" onPress={() => setRescheduling(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Send request" loading={respond.isPending} onPress={() => respond.mutate({ response: "reschedule_requested", message: message.trim() || undefined })} />
              </View>
            </HStack>
          </VStack>
        ) : (
          <HStack>
            {i.status === "proposed" ? (
              <View style={{ flex: 1 }}>
                <Button label="Confirm" loading={respond.isPending} onPress={() => respond.mutate({ response: "confirmed" })} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button label="Request another time" variant="secondary" onPress={() => setRescheduling(true)} />
            </View>
          </HStack>
        )
      ) : null}
    </Card>
  );
}
