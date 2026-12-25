import { Stack } from "expo-router";
import { useStackOptions } from "@/lib/navigation";
import { t } from "@/lib/i18n";

export default function WorkMoreStack() {
  const options = useStackOptions();
  return (
    <Stack screenOptions={options}>
      <Stack.Screen name="index" options={{ title: t("More") }} />
      <Stack.Screen name="availability" options={{ headerLargeTitleEnabled: false, title: t("Usual availability") }} />
    </Stack>
  );
}
