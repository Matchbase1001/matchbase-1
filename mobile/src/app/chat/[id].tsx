import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Ellipsis, Pin, Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { CHAT_KEY, useChatThread, whenLabel } from "@/api/chat";
import { ErrorState, SkeletonList, Text, useToast } from "@/components/ui";
import { elevation, space, useTheme } from "@/theme";
import { t } from "@/lib/i18n";

/** One chat room: messages oldest first, and a box to write. */
export default function ChatThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const thread = useChatThread(id);
  const { colors } = useTheme();
  const [text, setText] = useState("");
  const toast = useToast();
  const qc = useQueryClient();
  const scroll = useRef<ScrollView>(null);
  const send = useMutation({
    mutationFn: (body: string) => api.post(`/teams/chat/${id}`, { body, clientId: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}` }),
    onSuccess: () => {
      setText("");
      void qc.invalidateQueries({ queryKey: CHAT_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const report = useMutation({
    mutationFn: (args: { messageId: string; reason: string }) => api.post(`/teams/chat/${id}/report`, args),
    onSuccess: () => toast.success(t("Reported. The business's managers and Matchbase will look at it.")),
    onError: (err) => toast.error(errorMessage(err)),
  });
  const block = useMutation({
    mutationFn: (args: { userId: string; block: boolean }) => api.post("/teams/chat-block", args),
    onSuccess: (_d, args) => {
      toast.success(args.block ? t("Blocked. You won't see their messages.") : t("Unblocked."));
      void qc.invalidateQueries({ queryKey: CHAT_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  /** Long-press a message: report it, or block the person who sent it. */
  const messageMenu = (m: { id: string; senderUserId?: string; senderName: string; mine: boolean }) => {
    if (m.mine) return;
    Alert.alert(m.senderName, undefined, [
      {
        text: t("Report message"),
        onPress: () =>
          Alert.alert(t("Why are you reporting this?"), undefined, [
            ...[t("Harassment or bullying"), t("Offensive or inappropriate"), t("Spam"), t("Something else")].map((reason) => ({ text: reason, onPress: () => report.mutate({ messageId: m.id, reason }) })),
            { text: t("Cancel"), style: "cancel" as const },
          ]),
      },
      ...(m.senderUserId
        ? [
            {
              text: t("Block {name}", { name: m.senderName }),
              style: "destructive" as const,
              onPress: () =>
                Alert.alert(t("Block {name}?", { name: m.senderName }), t("You won't see their messages and they can't message you directly. Announcements from managers still show."), [
                  { text: t("Cancel"), style: "cancel" },
                  { text: t("Block"), style: "destructive", onPress: () => block.mutate({ userId: m.senderUserId!, block: true }) },
                ]),
            },
          ]
        : []),
      { text: t("Cancel"), style: "cancel" },
    ]);
  };
  const other = thread.data?.otherUserId;
  const headerMenu = other
    ? () =>
        Alert.alert(thread.data?.title ?? "", undefined, [
          thread.data?.blocked
            ? { text: t("Unblock"), onPress: () => block.mutate({ userId: other, block: false }) }
            : {
                text: t("Block {name}", { name: thread.data?.title ?? "" }),
                style: "destructive" as const,
                onPress: () => block.mutate({ userId: other, block: true }),
              },
          { text: t("Cancel"), style: "cancel" as const },
        ])
    : undefined;
  const count = thread.data?.messages.length ?? 0;
  useEffect(() => {
    if (count) setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [count]);
  const body = text.trim();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen
        options={{
          title: thread.data?.title ?? "Chat",
          headerRight: headerMenu
            ? () => (
                <Pressable accessibilityRole="button" accessibilityLabel={t("Chat options")} hitSlop={10} onPress={headerMenu}>
                  <Ellipsis size={22} color={colors.foreground} />
                </Pressable>
              )
            : undefined,
        }}
      />
      {thread.data?.blocked ? (
        <View style={{ padding: space.md, backgroundColor: colors.warningBg }}>
          <Text variant="footnote" style={{ color: colors.warningFg, textAlign: "center" }}>
            {t("You blocked this person. Tap ⋯ to unblock.")}
          </Text>
        </View>
      ) : null}
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.lg, gap: space.sm }}>
        {thread.isPending ? <SkeletonList rows={5} /> : null}
        {thread.isError ? <ErrorState error={thread.error} onRetry={() => thread.refetch()} /> : null}
        {thread.data && !count ? (
          <Text color="muted" style={{ textAlign: "center", marginTop: space.xl }}>{t("No messages yet. Say hello.")}</Text>
        ) : null}
        {thread.data?.messages.map((m) => (
          <View key={m.id} style={{ alignItems: m.mine ? "flex-end" : "flex-start" }}>
            {!m.mine ? (
              <Text variant="caption" color="muted" style={{ marginBottom: 2 }}>
                {m.senderName}
              </Text>
            ) : null}
            <Pressable
              onLongPress={() => messageMenu(m)}
              delayLongPress={350}
              accessibilityHint={m.mine ? undefined : t("Long-press to report or block")}
              style={{
                maxWidth: "82%",
                borderRadius: 20,
                borderBottomRightRadius: m.mine ? 6 : 20,
                borderBottomLeftRadius: m.mine ? 20 : 6,
                paddingHorizontal: 14,
                paddingVertical: 9,
                backgroundColor: m.announcement ? colors.warningBg : m.mine ? colors.primary : colors.surface,
                ...(m.mine || m.announcement ? null : elevation(colors)),
              }}
            >
              {m.pinned ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 2 }}>
                  <Pin size={12} color={colors.warningFg} />
                  <Text variant="caption" style={{ color: colors.warningFg }}>{t("Announcement")}</Text>
                </View>
              ) : null}
              <Text style={{ color: m.mine && !m.announcement ? colors.primaryForeground : colors.foreground }}>{m.announcement ? m.body.replace(/^📣 /, "") : m.body}</Text>
              {m.attachments.length ? (
                <Text variant="caption" style={{ color: m.mine ? colors.primaryForeground : colors.muted }}>
                  {m.attachments.map((a) => `📎 ${a.fileName}`).join("  ")}
                </Text>
              ) : null}
            </Pressable>
            <Text variant="caption" color="muted" style={{ marginTop: 2 }}>
              {whenLabel(m.at)}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: space.sm, padding: space.md, backgroundColor: colors.surface, ...elevation(colors, 2) }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t("Message")}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={4000}
          accessibilityLabel="Message"
          style={{
            flex: 1,
            maxHeight: 120,
            minHeight: 40,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: colors.border,
            color: colors.foreground,
            backgroundColor: colors.background,
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!body || send.isPending}
          onPress={() => send.mutate(body)}
          style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: body ? colors.primary : colors.border }}
        >
          <Send size={18} color={colors.primaryForeground} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
