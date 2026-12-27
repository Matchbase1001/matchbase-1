import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Pin, Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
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
  const count = thread.data?.messages.length ?? 0;
  useEffect(() => {
    if (count) setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 50);
  }, [count]);
  const body = text.trim();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: thread.data?.title ?? "Chat" }} />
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
            <View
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
            </View>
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
