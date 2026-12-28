import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { Megaphone, Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { api, errorMessage } from "@/api/client";
import { CHAT_KEY, useAnnouncementThread, whenLabel } from "@/api/chat";
import { Avatar, Card, ErrorState, HStack, SkeletonList, Text, useToast, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { elevation, space, useTheme } from "@/theme";

/** One announcement and its comments: employees ask questions, managers answer. */
export default function AnnouncementScreen() {
  const { c, m } = useLocalSearchParams<{ c: string; m: string }>();
  const thread = useAnnouncementThread(c, m);
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const scroll = useRef<ScrollView>(null);
  const send = useMutation({
    mutationFn: (body: string) => api.post(`/teams/announcements/${c}/${m}/comments`, { body, clientId: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}` }),
    onSuccess: () => {
      setText("");
      void qc.invalidateQueries({ queryKey: CHAT_KEY });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const count = thread.data?.comments.length ?? 0;
  useEffect(() => {
    if (count) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [count]);
  const d = thread.data;
  const body = text.trim();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: d?.room ?? t("Announcement") }} />
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.lg, gap: space.md }}>
        {thread.isPending ? <SkeletonList rows={3} /> : null}
        {thread.isError ? <ErrorState error={thread.error} onRetry={() => thread.refetch()} /> : null}
        {d ? (
          <>
            <Card>
              <VStack gap={space.sm}>
                <HStack gap={space.sm} style={{ alignItems: "center" }}>
                  <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: colors.warningBg }}>
                    <Megaphone size={17} color={colors.warningFg} />
                  </View>
                  <VStack gap={0} style={{ flex: 1 }}>
                    <Text weight="700">{d.announcement.by}</Text>
                    <Text variant="caption" color="muted">
                      {new Date(d.announcement.at).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                    </Text>
                  </VStack>
                </HStack>
                <Text variant="body">{d.announcement.body}</Text>
              </VStack>
            </Card>
            <Text variant="footnote" weight="700" color="muted">
              {count ? t("{n} comments", { n: count }) : t("No questions yet. Ask one below.")}
            </Text>
            {d.comments.map((x) => (
              <HStack key={x.id} gap={space.sm} style={{ alignItems: "flex-start" }}>
                <Avatar name={x.mine ? "You" : x.senderName} size={28} />
                <VStack gap={2} style={{ flex: 1, padding: space.sm, borderRadius: 14, backgroundColor: x.mine ? colors.primarySoft : colors.surface, ...(x.mine ? null : elevation(colors)) }}>
                  <Text variant="caption" weight="700">
                    {x.senderName} <Text variant="caption" color="muted">· {whenLabel(x.at)}</Text>
                  </Text>
                  <Text>{x.body}</Text>
                </VStack>
              </HStack>
            ))}
          </>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: space.sm, padding: space.md, backgroundColor: colors.surface, ...elevation(colors, 2) }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={t("Ask a question or comment")}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={2000}
          accessibilityLabel={t("Comment")}
          style={{ flex: 1, maxHeight: 120, minHeight: 40, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, color: colors.foreground, backgroundColor: colors.background }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Send")}
          disabled={!body || send.isPending || !d}
          onPress={() => send.mutate(body)}
          style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: body ? colors.primary : colors.border }}
        >
          <Send size={18} color={colors.primaryForeground} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
