import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function WorkTodayStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("Today"), headerShown: false }} />
    </Stack>
  );
}
