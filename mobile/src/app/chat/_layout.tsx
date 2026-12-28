import { router, Stack } from "expo-router";
import { ChevronLeft, X } from "lucide-react-native";
import { Pressable } from "react-native";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";
import { useTheme } from "@/theme";

/** Back (or close, for a pop-up) when this screen opened on its own from another tab. */
function Leave({ close }: { close?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={close ? t("Close") : t("Back")}
      hitSlop={12}
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      style={{ paddingRight: 8 }}
    >
      {close ? <X size={22} color={colors.foreground} /> : <ChevronLeft size={26} color={colors.primary} />}
    </Pressable>
  );
}

export default function ChatStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Team chat"), headerLeft: () => <Leave /> }} />
      <Stack.Screen name="[id]" options={{ title: t("Chat") }} />
      <Stack.Screen name="board" options={{ title: t("Announcements") }} />
      <Stack.Screen name="announcement" options={{ title: t("Announcement") }} />
      <Stack.Screen name="announce" options={{ title: t("New announcement"), presentation: "modal", headerLeft: () => <Leave close /> }} />
    </Stack>
  );
}
