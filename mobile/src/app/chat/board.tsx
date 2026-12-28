import { router } from "expo-router";
import { Megaphone, MessageSquare, Pin } from "lucide-react-native";
import { Pressable } from "react-native";
import { announcementHref, useBoard, whenLabel } from "@/api/chat";
import { Avatar, Banner, Button, Card, ErrorState, HStack, Screen, SkeletonList, Text, VStack } from "@/components/ui";
import { t } from "@/lib/i18n";
import { space, useTheme } from "@/theme";

/** Bulletin board: every announcement, newest first. Tap one to read it and ask a question. */
export default function Board() {
  const board = useBoard();
  const { colors } = useTheme();
  return (
    <Screen onRefresh={() => board.refetch()}>
      <VStack gap={space.md}>
        {board.data?.canAnnounce ? <Button label={t("New announcement")} icon={Megaphone} onPress={() => router.push("/chat/announce")} /> : null}
        {board.isPending ? <SkeletonList rows={4} /> : null}
        {board.isError ? <ErrorState error={board.error} onRetry={() => board.refetch()} /> : null}
        {board.data && !board.data.items.length ? <Banner icon={Megaphone} title={t("No announcements yet")} body={t("Announcements from your managers appear here, and you can ask questions under each one.")} /> : null}
        {board.data?.items.map((a) => (
          <Pressable key={a.messageId} accessibilityRole="button" accessibilityLabel={`${a.by}: ${a.body}`} onPress={() => router.push(announcementHref(a))}>
            <Card>
              <VStack gap={space.sm}>
                <HStack gap={space.sm} style={{ alignItems: "center" }}>
                  <Avatar name={a.by} size={32} />
                  <VStack gap={0} style={{ flex: 1 }}>
                    <Text weight="700">{a.by}</Text>
                    <Text variant="caption" color="muted">
                      {a.room} · {whenLabel(a.at)}
                    </Text>
                  </VStack>
                  {a.pinned ? <Pin size={14} color={colors.warningFg} accessibilityLabel={t("Pinned")} /> : null}
                </HStack>
                <Text numberOfLines={4}>{a.body}</Text>
                <HStack gap={5} style={{ alignItems: "center" }}>
                  <MessageSquare size={14} color={colors.primary} />
                  <Text variant="footnote" color="primary" weight="600">
                    {a.comments ? t("{n} comments", { n: a.comments }) : t("Ask a question")}
                  </Text>
                </HStack>
              </VStack>
            </Card>
          </Pressable>
        ))}
      </VStack>
    </Screen>
  );
}
