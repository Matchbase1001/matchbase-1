import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Megaphone, MessageCircle, Users } from "lucide-react-native";
import { useMemo, useState } from "react";
import { api, errorMessage } from "@/api/client";
import { announcementHref, CHAT_KEY, useChats, whenLabel } from "@/api/chat";
import { Pressable } from "react-native";
import { useAuth } from "@/auth/auth-provider";
import { Badge, Banner, Button, Card, Chip, ChipBar, ErrorState, ListRow, Screen, Section, SkeletonList, Text, TextField, useToast, VStack } from "@/components/ui";
import { space } from "@/theme";
import { t } from "@/lib/i18n";

/** Team chat: announcements, the workplace room, direct messages. */
export default function Chats() {
  const chats = useChats();
  const { state } = useAuth();
  const isManager = state.status === "signedIn" && state.mode === "employer";
  const [q, setQ] = useState("");
  const toast = useToast();
  const qc = useQueryClient();
  const start = useMutation({
    mutationFn: (p: { orgId: string; userId: string }) => api.post<{ conversationId: string }>("/teams/chat-direct", p),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: CHAT_KEY });
      router.push(`/chat/${r.conversationId}`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const d = chats.data;
  const people = useMemo(() => (d?.people ?? []).filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12), [d, q]);
  return (
    <Screen onRefresh={() => chats.refetch()}>
      <VStack gap={space.lg}>
        {isManager ? <Button label={t("New announcement")} icon={Megaphone} onPress={() => router.push("/chat/announce")} /> : null}
        {chats.isPending ? <SkeletonList rows={4} /> : null}
        {chats.isError ? <ErrorState error={chats.error} onRetry={() => chats.refetch()} /> : null}
        {d?.announcements.length ? (
          <Section title={t("Announcements")}>
            {d.announcements.slice(0, 3).map((a) => (
              <Pressable key={a.messageId} accessibilityRole="button" onPress={() => router.push(announcementHref(a))}>
                <Card>
                  <VStack gap={4}>
                    <Text variant="footnote" color="muted">
                      {a.by} · {a.room} · {whenLabel(a.at)}
                    </Text>
                    <Text numberOfLines={3}>{a.body}</Text>
                    <Text variant="footnote" color="primary" weight="600">
                      {a.comments ? t("{n} comments", { n: a.comments }) : t("Ask a question")}
                    </Text>
                  </VStack>
                </Card>
              </Pressable>
            ))}
            <ListRow title={t("All announcements")} subtitle={t("Bulletin board: past announcements and questions")} icon={Megaphone} onPress={() => router.push("/chat/board")} />
          </Section>
        ) : null}
        {d && !d.announcements.length ? <ListRow title={t("All announcements")} subtitle={t("Bulletin board: past announcements and questions")} icon={Megaphone} onPress={() => router.push("/chat/board")} /> : null}
        {d && !d.rooms.length ? <Banner icon={MessageCircle} title={t("No chats yet")} body={t("Your workplace chat appears here once you're on a team.")} /> : null}
        {d?.rooms.length ? (
          <Section title={t("Chats")}>
            {d.rooms.map((r) => (
              <ListRow
                key={r.conversationId}
                title={r.title}
                subtitle={r.lastMessage ? `${r.lastMessage.senderName}: ${r.lastMessage.body}` : r.kind === "workplace" ? t("Everyone at this workplace") : t("No messages yet")}
                icon={r.kind === "direct" ? MessageCircle : Users}
                accessory={
                  r.unread ? (
                    <Badge label={String(r.unread)} tone="warning" />
                  ) : r.lastMessage ? (
                    <Text variant="footnote" color="muted">
                      {whenLabel(r.lastMessage.at)}
                    </Text>
                  ) : undefined
                }
                onPress={() => router.push(`/chat/${r.conversationId}`)}
              />
            ))}
          </Section>
        ) : null}
        {d?.people.length ? (
          <Section title={t("Message someone")}>
            <TextField label={t("Search your team")} value={q} onChangeText={setQ} placeholder={t("Name")} />
            <ChipBar>
              {people.map((p) => (
                <Chip key={`${p.orgId}-${p.userId}`} label={p.name} selected={false} onPress={() => start.mutate({ orgId: p.orgId, userId: p.userId })} />
              ))}
            </ChipBar>
          </Section>
        ) : null}
      </VStack>
    </Screen>
  );
}
