import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function ChatStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Team chat") }} />
      <Stack.Screen name="[id]" options={{ title: t("Chat") }} />
      <Stack.Screen name="announce" options={{ title: t("New announcement"), presentation: "modal" }} />
    </Stack>
  );
}
